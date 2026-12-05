// app/api/claim/discord/callback/route.ts
// Discord OAuth return. Verifies the state, exchanges the code for the user's identity, checks
// guild membership + verified role with the bot, stores a signed identity cookie and sends
// the player back to /claim with the result.
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { verifySignedToken } from "@/lib/anti-bypass";
import {
  DISCORD_ID_COOKIE,
  DISCORD_ID_TTL_SEC,
  DISCORD_STATE_COOKIE,
  checkMembership,
  discordConfigured,
  exchangeCodeForUser,
  isHttps,
  markVerified,
  redirectUri,
  signIdentity,
} from "@/lib/discord-oauth";

export const dynamic = "force-dynamic";

type State = { t: string; n: string; s: string; h: string };

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code") || "";
  const stateRaw = searchParams.get("state") || "";

  const v = verifySignedToken<State>(stateRaw);
  const state = v.valid && v.payload?.t === "dcs" ? v.payload : null;

  const back = new URL("/claim", req.url);
  if (state?.s) back.searchParams.set("script", state.s);
  if (state?.h) back.searchParams.set("hwid", state.h);

  const finish = (status: string, identity?: { id: string; tag: string; accessToken: string; ttlSec: number }) => {
    back.searchParams.set("discord", status);
    const res = NextResponse.redirect(back);
    res.cookies.set({ name: DISCORD_STATE_COOKIE, value: "", path: "/", maxAge: 0 });
    if (identity) {
      const ttl = Math.min(DISCORD_ID_TTL_SEC, identity.ttlSec);
      res.cookies.set({
        name: DISCORD_ID_COOKIE,
        value: signIdentity(identity.id, identity.tag, identity.accessToken, ttl),
        httpOnly: true,
        secure: isHttps(req),
        sameSite: "lax",
        path: "/",
        maxAge: ttl,
      });
    }
    return res;
  };

  if (!discordConfigured()) return finish("unavailable");
  // Player pressed "Cancel" on Discord's screen.
  if (searchParams.get("error")) return finish("cancelled");

  const cookieNonce = req.cookies.get(DISCORD_STATE_COOKIE)?.value || "";
  const nonceOk =
    state &&
    cookieNonce.length === state.n.length &&
    crypto.timingSafeEqual(Buffer.from(cookieNonce), Buffer.from(state.n));
  if (!state || !nonceOk || !code) return finish("expired");

  const user = await exchangeCodeForUser(code, redirectUri(req));
  if (!user) return finish("failed");

  const membership = await checkMembership(user.accessToken);
  if (membership === "reauth") return finish("failed"); // token rejected right after issuing it
  // Identity (incl. access token) is stored either way so the page can poll membership and the
  // claim API can re-check live before handing out a key. If Discord couldn't be asked right now
  // ("error"), the page just keeps checking; no scary banner.
  const res = finish(membership === "error" ? "checking" : membership, user);
  if (membership === "verified") markVerified(res, req, user.id);
  return res;
}
