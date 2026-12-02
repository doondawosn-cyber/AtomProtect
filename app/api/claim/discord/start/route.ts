// app/api/claim/discord/start/route.ts
// Starts "Login with Discord" for key claiming: issues a signed, single-browser OAuth state
// and redirects to Discord's consent screen (scope: identify).
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { createSignedToken } from "@/lib/anti-bypass";
import { DISCORD_SCOPES, DISCORD_STATE_COOKIE, discordConfig, discordConfigured, isHttps, redirectUri } from "@/lib/discord-oauth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const script = (searchParams.get("script") || "").trim().slice(0, 64);
  const hwid = (searchParams.get("hwid") || "").trim().slice(0, 128);
  const back = new URL("/claim", req.url);
  if (/^[a-z0-9_-]{1,64}$/i.test(script)) back.searchParams.set("script", script);

  if (!discordConfigured()) {
    back.searchParams.set("discord", "unavailable");
    return NextResponse.redirect(back);
  }

  const nonce = crypto.randomBytes(16).toString("hex");
  const state = createSignedToken({
    t: "dcs",
    n: nonce,
    s: /^[a-z0-9_-]{1,64}$/i.test(script) ? script : "",
    h: /^[A-Za-z0-9_-]{1,128}$/.test(hwid) ? hwid : "",
    exp: Date.now() + 10 * 60 * 1000,
  });

  const auth = new URL("https://discord.com/oauth2/authorize");
  auth.searchParams.set("client_id", discordConfig().clientId);
  auth.searchParams.set("response_type", "code");
  auth.searchParams.set("redirect_uri", redirectUri(req));
  auth.searchParams.set("scope", DISCORD_SCOPES);
  auth.searchParams.set("state", state);
  // No prompt=none: the guilds.members.read scope needs a consent screen the first time.

  const res = NextResponse.redirect(auth);
  // Binds the OAuth round-trip to this browser (CSRF / login-fixation guard).
  res.cookies.set({
    name: DISCORD_STATE_COOKIE,
    value: nonce,
    httpOnly: true,
    secure: isHttps(req),
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
  return res;
}
