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
import type { NextRequest } from "next/server";
import { createSignedToken, verifySignedToken } from "@/lib/anti-bypass";

const API = "https://discord.com/api/v10";
export const DISCORD_SCOPES = "identify guilds.members.read";

export const DISCORD_STATE_COOKIE = "atom_dc_state";
export const DISCORD_ID_COOKIE = "atom_dc";
export const DISCORD_ID_TTL_SEC = 60 * 60; // identity cookie: 1 hour

export type DiscordIdentity = { t: "dc"; id: string; tag: string; at: string; exp: number };

export function discordConfig() {
  return {
    clientId: (process.env.DISCORD_CLIENT_ID || "").trim(),
    clientSecret: (process.env.DISCORD_CLIENT_SECRET || "").trim(),
    guildId: (process.env.DISCORD_GUILD_ID || "").trim(),
    verifiedRoleId: (process.env.DISCORD_VERIFIED_ROLE_ID || "").trim(),
  };
}

/** True when OAuth + the membership check have everything they need (bot token NOT required). */
export function discordConfigured(): boolean {
  const c = discordConfig();
  return Boolean(c.clientId && c.clientSecret && c.guildId);
}

export function siteOrigin(req: NextRequest): string {
  const proto = req.headers.get("x-forwarded-proto") || req.nextUrl.protocol.replace(":", "") || "https";
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || req.nextUrl.host;
  return `${proto}://${host}`;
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
): Promise<{ id: string; tag: string; accessToken: string } | null> {
  const c = discordConfig();
  const tokenRes = await fetch(`${API}/oauth2/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: c.clientId,
      client_secret: c.clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirect,
    }),
    cache: "no-store",
  });
  if (!tokenRes.ok) return null;
  const tok = (await tokenRes.json()) as { access_token?: string; token_type?: string };
  if (!tok.access_token) return null;

  const meRes = await fetch(`${API}/users/@me`, {
    headers: { Authorization: `${tok.token_type || "Bearer"} ${tok.access_token}` },
    cache: "no-store",
  });
  if (!meRes.ok) return null;
  const me = (await meRes.json()) as { id?: string; username?: string; global_name?: string | null };
  if (!me.id || !/^\d{5,25}$/.test(me.id)) return null;
  return {
    id: me.id,
    tag: String(me.global_name || me.username || me.id).slice(0, 64),
    accessToken: tok.access_token,
  };
}

export type MembershipStatus = "verified" | "not_member" | "not_verified" | "error";

/**
 * Read the signed-in user's own membership in our guild using THEIR access token.
 * 200 -> in guild (check roles); 404 -> not a member; 401/403 -> token/scope problem.
 */
export async function checkMembership(accessToken: string): Promise<MembershipStatus> {
  const c = discordConfig();
  if (!accessToken || !c.guildId) return "error";
  try {
    const res = await fetch(`${API}/users/@me/guilds/${c.guildId}/member`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store",
    });
    if (res.status === 404) return "not_member";
    if (!res.ok) return "error";
    const member = (await res.json()) as { roles?: string[]; pending?: boolean };
    if (member.pending) return "not_verified"; // hasn't passed membership screening yet
    if (c.verifiedRoleId && !(member.roles || []).includes(c.verifiedRoleId)) return "not_verified";
    return "verified";
  } catch {
    return "error";
  }
}

export function signIdentity(id: string, tag: string, accessToken: string): string {
  return createSignedToken<DiscordIdentity>({
    t: "dc",
    id,
    tag,
    at: accessToken,
    exp: Date.now() + DISCORD_ID_TTL_SEC * 1000,
  });
}

/** Read + verify the signed identity cookie set by the OAuth callback. */
export function readIdentity(req: NextRequest): { id: string; tag: string; accessToken: string } | null {
  const raw = req.cookies.get(DISCORD_ID_COOKIE)?.value;
  if (!raw) return null;
  const v = verifySignedToken<DiscordIdentity>(raw);
  if (!v.valid || !v.payload || v.payload.t !== "dc" || !/^\d{5,25}$/.test(v.payload.id)) return null;
  return { id: v.payload.id, tag: v.payload.tag, accessToken: v.payload.at || "" };
}
