// lib/discord-oauth.ts
// "Login with Discord" key claiming. The player signs in with Discord (scopes: identify +
// guilds.members.read). We then read THEIR OWN membership in our guild with their access token
// (`GET /users/@me/guilds/{guild}/member`), which returns their roles — no bot token and no
// privileged gateway intent required, so it can't hit the bot REST member-fetch quirk.
// Verified = in the guild AND holding the verified role (granted by the bot's Verify button).
//
// Env: DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_GUILD_ID,
//      DISCORD_VERIFIED_ROLE_ID (optional: membership alone is enough when unset),
//      DISCORD_REDIRECT_URI (optional: defaults to <origin>/api/claim/discord/callback).
import type { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { createSignedToken, verifySignedToken } from "@/lib/anti-bypass";
import { requestBaseUrl } from "@/lib/ip";

const API = "https://discord.com/api/v10";
export const DISCORD_SCOPES = "identify guilds.members.read";
// Discord asks every API client to send a descriptive User-Agent; browser-like or missing ones
// can be refused with 403 / code 40333 "internal network error".
const DISCORD_UA = "DiscordBot (https://www.atomprotect.app, 1.0)";

export const DISCORD_STATE_COOKIE = "atom_dc_state";
export const DISCORD_ID_COOKIE = "atom_dc";
// How long the site remembers who you are on Discord. It used to be 1 hour, so a player who came
// back later for another script's key had to sign in again. Discord access tokens last 7 days;
// the identity cookie now lives as long as the token does (capped at 7 days).
export const DISCORD_ID_TTL_SEC = 7 * 24 * 60 * 60;

export type DiscordIdentity = { t: "dc"; id: string; tag: string; at: string; exp: number };

export function discordConfig() {
  return {
    clientId: (process.env.DISCORD_CLIENT_ID || "").trim(),
    clientSecret: (process.env.DISCORD_CLIENT_SECRET || "").trim(),
    guildId: (process.env.DISCORD_GUILD_ID || "").trim(),
    verifiedRoleId: (process.env.DISCORD_VERIFIED_ROLE_ID || "").trim(),
    verifyChannelId: (process.env.DISCORD_VERIFY_CHANNEL_ID || "").trim(),
  };
}

/** Direct link to the server's verification channel (null when the channel id isn't configured). */
export function verifyChannelUrl(): string | null {
  const c = discordConfig();
  if (!/^\d{5,25}$/.test(c.guildId) || !/^\d{5,25}$/.test(c.verifyChannelId)) return null;
  return `https://discord.com/channels/${c.guildId}/${c.verifyChannelId}`;
}

/** True when OAuth + the membership check have everything they need (bot token NOT required). */
export function discordConfigured(): boolean {
  const c = discordConfig();
  return Boolean(c.clientId && c.clientSecret && c.guildId);
}

export function siteOrigin(req: NextRequest): string {
  // Validated Host / protocol (raw x-forwarded-host used to be trusted here).
  return requestBaseUrl(req);
}

export function redirectUri(req: NextRequest): string {
  return (process.env.DISCORD_REDIRECT_URI || "").trim() || `${siteOrigin(req)}/api/claim/discord/callback`;
}

export function isHttps(req: NextRequest): boolean {
  return req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https";
}

/** Exchange an OAuth code for the signed-in user's id, display tag and access token. */
export async function exchangeCodeForUser(
  code: string,
  redirect: string
): Promise<{ id: string; tag: string; accessToken: string; ttlSec: number } | null> {
  const c = discordConfig();
  const tokenRes = await fetch(`${API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": DISCORD_UA },
    body: new URLSearchParams({
      client_id: c.clientId,
      client_secret: c.clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirect,
    }),
    cache: "no-store",
  });
  if (!tokenRes.ok) {
    console.error("[discord-oauth] token exchange failed:", tokenRes.status, (await tokenRes.text()).slice(0, 200));
    return null;
  }
  const tok = (await tokenRes.json()) as { access_token?: string; token_type?: string; expires_in?: number };
  if (!tok.access_token) return null;

  const meRes = await fetch(`${API}/users/@me`, {
    headers: { Authorization: `${tok.token_type || "Bearer"} ${tok.access_token}`, "User-Agent": DISCORD_UA },
    cache: "no-store",
  });
  if (!meRes.ok) {
    console.error("[discord-oauth] /users/@me failed:", meRes.status, (await meRes.text()).slice(0, 200));
    return null;
  }
  const me = (await meRes.json()) as { id?: string; username?: string; global_name?: string | null };
  if (!me.id || !/^\d{5,25}$/.test(me.id)) return null;
  const expiresIn = Number(tok.expires_in) > 0 ? Number(tok.expires_in) : DISCORD_ID_TTL_SEC;
  return {
    id: me.id,
    tag: String(me.global_name || me.username || me.id).slice(0, 64),
    accessToken: tok.access_token,
    // Forget the identity a little before Discord does, so we never hold a dead token.
    ttlSec: Math.max(60, Math.min(DISCORD_ID_TTL_SEC, expiresIn - 300)),
  };
}

/**
 * verified / not_member / not_verified: a real answer from Discord.
 * reauth: Discord no longer accepts the stored access token (revoked/expired): sign in again.
 * error: Discord couldn't be asked right now (rate limit, outage); try again shortly.
 */
export type MembershipStatus = "verified" | "not_member" | "not_verified" | "reauth" | "error";

/**
 * Read the signed-in user's own membership in our guild using THEIR access token.
 * 200 -> in guild (check roles); 404 -> not a member; 401 -> token no longer valid.
 */
export async function checkMembership(accessToken: string): Promise<MembershipStatus> {
  const c = discordConfig();
  if (!accessToken || !c.guildId) return "error";
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  // Discord occasionally refuses a perfectly good request (429 rate limit, 5xx, or a 403 from its
  // edge). One such blip right after sign-in used to show "Couldn't reach Discord" and fail the
  // claim, so transient failures are retried a few times before giving up.
  const MAX_ATTEMPTS = 3;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${API}/users/@me/guilds/${c.guildId}/member`, {
        headers: { Authorization: `Bearer ${accessToken}`, "User-Agent": DISCORD_UA },
        cache: "no-store",
      });
    } catch (err) {
      console.error(`[discord-oauth] member check attempt ${attempt} threw:`, err);
      if (attempt < MAX_ATTEMPTS) await sleep(500 * attempt);
      continue;
    }
    if (res.status === 404) return "not_member";
    if (res.status === 401) return "reauth";
    if (res.ok) {
      const member = (await res.json()) as { roles?: string[]; pending?: boolean };
      if (member.pending) return "not_verified"; // hasn't passed membership screening yet
      if (c.verifiedRoleId && !(member.roles || []).includes(c.verifiedRoleId)) return "not_verified";
      return "verified";
    }
    const text = (await res.text().catch(() => "")).slice(0, 200);
    console.error(
      `[discord-oauth] member check attempt ${attempt} failed: ${res.status}`,
      `retry-after=${res.headers.get("retry-after")} scope=${res.headers.get("x-ratelimit-scope")}`,
      text
    );
    if (attempt >= MAX_ATTEMPTS) break;
    let waitMs = 500 * attempt;
    if (res.status === 429) {
      let retryAfter = Number(res.headers.get("retry-after")) || 0;
      try {
        retryAfter = Number(JSON.parse(text).retry_after) || retryAfter;
      } catch {}
      if (retryAfter > 4) break; // long rate limit: let the caller fall back / try later
      waitMs = Math.ceil(retryAfter * 1000) + 150;
    }
    await sleep(waitMs);
  }
  return "error";
}

// "Recently verified" memory. Once Discord has confirmed the player holds the verified role, a
// short-lived signed cookie remembers it, so a Discord hiccup on the NEXT check (e.g. the claim a
// second later) doesn't block them. Only used when Discord can't be reached; a real
// not_member / not_verified answer always wins.
export const DISCORD_VERIFIED_COOKIE = "atom_dc_ok";
const VERIFIED_MEMORY_SEC = 30 * 60;

export function markVerified(res: NextResponse, req: NextRequest, discordId: string) {
  res.cookies.set({
    name: DISCORD_VERIFIED_COOKIE,
    value: createSignedToken({ t: "dcv", id: discordId, exp: Date.now() + VERIFIED_MEMORY_SEC * 1000 }),
    httpOnly: true,
    secure: isHttps(req),
    sameSite: "lax",
    path: "/",
    maxAge: VERIFIED_MEMORY_SEC,
  });
}

export function recentlyVerified(req: NextRequest, discordId: string): boolean {
  const raw = req.cookies.get(DISCORD_VERIFIED_COOKIE)?.value;
  if (!raw) return false;
  const v = verifySignedToken<{ t: string; id: string }>(raw);
  return Boolean(v.valid && v.payload?.t === "dcv" && v.payload.id === discordId);
}

/** checkMembership, falling back to a recent confirmed "verified" if Discord can't be reached. */
export async function membershipFor(req: NextRequest, who: { id: string; accessToken: string }): Promise<MembershipStatus> {
  const status = await checkMembership(who.accessToken);
  if (status === "error" && recentlyVerified(req, who.id)) return "verified";
  return status;
}

// The identity cookie carries the player's Discord access token (needed to re-check guild
// membership at claim time). It used to sit in the cookie in plain base64, so anything that could
// read the cookie value (a browser extension, a shared computer, a log) got a live Discord token.
// It is now AES-256-GCM encrypted with a key derived from ANTI_BYPASS_SECRET.
function tokenKey(): Buffer {
  const secret = process.env.ANTI_BYPASS_SECRET || "";
  if (!secret) throw new Error("ANTI_BYPASS_SECRET is not configured; cannot encrypt the Discord session.");
  return crypto.createHash("sha256").update("atom-discord-at:" + secret).digest();
}

function sealAccessToken(token: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", tokenKey(), iv);
  const enc = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return "v1." + Buffer.concat([iv, cipher.getAuthTag(), enc]).toString("base64url");
}

function openAccessToken(sealed: string): string {
  if (!sealed || !sealed.startsWith("v1.")) return ""; // old plain-text cookies: treat as signed out
  try {
    const buf = Buffer.from(sealed.slice(3), "base64url");
    if (buf.length < 29) return "";
    const decipher = crypto.createDecipheriv("aes-256-gcm", tokenKey(), buf.subarray(0, 12));
    decipher.setAuthTag(buf.subarray(12, 28));
    return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

export function signIdentity(id: string, tag: string, accessToken: string, ttlSec: number = DISCORD_ID_TTL_SEC): string {
  return createSignedToken<DiscordIdentity>({
    t: "dc",
    id,
    tag,
    at: sealAccessToken(accessToken),
    exp: Date.now() + ttlSec * 1000,
  });
}

/** Read + verify the signed identity cookie set by the OAuth callback. */
export function readIdentity(req: NextRequest): { id: string; tag: string; accessToken: string } | null {
  const raw = req.cookies.get(DISCORD_ID_COOKIE)?.value;
  if (!raw) return null;
  const v = verifySignedToken<DiscordIdentity>(raw);
  if (!v.valid || !v.payload || v.payload.t !== "dc" || !/^\d{5,25}$/.test(v.payload.id)) return null;
  const accessToken = openAccessToken(v.payload.at || "");
  if (!accessToken) return null; // undecryptable or pre-encryption cookie: sign in again
  return { id: v.payload.id, tag: v.payload.tag, accessToken };
}
