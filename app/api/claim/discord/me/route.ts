// app/api/claim/discord/me/route.ts
// Who is signed in with Discord on this browser, and are they a verified member right now?
// DELETE signs out (clears the identity cookie).
import { NextRequest, NextResponse } from "next/server";
import {
  DISCORD_ID_COOKIE,
  DISCORD_VERIFIED_COOKIE,
  discordConfigured,
  markVerified,
  membershipFor,
  readIdentity,
  verifyChannelUrl,
} from "@/lib/discord-oauth";
import { dbService } from "@/lib/store";

export const dynamic = "force-dynamic";

const noStore = { "Cache-Control": "no-store" };

export async function GET(req: NextRequest) {
  if (!discordConfigured()) {
    return NextResponse.json({ available: false, signed_in: false }, { headers: noStore });
  }
  const verify_url = verifyChannelUrl();
  const who = readIdentity(req);
  if (!who) return NextResponse.json({ available: true, signed_in: false, verify_url }, { headers: noStore });
  const [status, claimedBefore] = await Promise.all([
    membershipFor(req, who),
    dbService.hasDiscordClaimedAnyKey(who.id).catch(() => true),
  ]);
  if (status === "reauth") {
    // Discord no longer accepts the stored token: forget it so the page offers "Verify with
    // Discord" again instead of spinning on "Checking your membership..." forever.
    const res = NextResponse.json(
      { available: true, signed_in: false, reauth: true, verify_url },
      { headers: noStore }
    );
    res.cookies.set({ name: DISCORD_ID_COOKIE, value: "", path: "/", maxAge: 0 });
    res.cookies.set({ name: DISCORD_VERIFIED_COOKIE, value: "", path: "/", maxAge: 0 });
    return res;
  }
  // first_key_free tells the page whether to hand the key out right after verifying or show the
  // checkpoint tasks. Display only: /api/claim enforces the same rule server-side.
  const res = NextResponse.json(
    { available: true, signed_in: true, tag: who.tag, status, first_key_free: !claimedBefore, verify_url },
    { headers: noStore }
  );
  if (status === "verified") markVerified(res, req, who.id);
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ signed_in: false });
  res.cookies.set({ name: DISCORD_ID_COOKIE, value: "", path: "/", maxAge: 0 });
  res.cookies.set({ name: DISCORD_VERIFIED_COOKIE, value: "", path: "/", maxAge: 0 });
  return res;
}
