// app/api/claim/discord/me/route.ts
// Who is signed in with Discord on this browser, and are they a verified member right now?
// DELETE signs out (clears the identity cookie).
import { NextRequest, NextResponse } from "next/server";
import { DISCORD_ID_COOKIE, checkMembership, discordConfigured, readIdentity } from "@/lib/discord-oauth";
import { dbService } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!discordConfigured()) {
    return NextResponse.json({ available: false, signed_in: false });
  }
  const who = readIdentity(req);
  if (!who) return NextResponse.json({ available: true, signed_in: false });
  const [status, claimedBefore] = await Promise.all([
    checkMembership(who.accessToken),
    dbService.hasDiscordClaimedAnyKey(who.id),
  ]);
  // first_key_free tells the page whether to hand the key out right after verifying or show the
  // checkpoint tasks. Display only: /api/claim enforces the same rule server-side.
  return NextResponse.json(
    { available: true, signed_in: true, tag: who.tag, status, first_key_free: !claimedBefore },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE() {
  const res = NextResponse.json({ signed_in: false });
  res.cookies.set({ name: DISCORD_ID_COOKIE, value: "", path: "/", maxAge: 0 });
  return res;
}
