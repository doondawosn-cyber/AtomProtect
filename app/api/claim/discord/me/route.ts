// app/api/claim/discord/me/route.ts
// Who is signed in with Discord on this browser, and are they a verified member right now?
// DELETE signs out (clears the identity cookie).
import { NextRequest, NextResponse } from "next/server";
import { DISCORD_ID_COOKIE, checkMembership, discordConfigured, readIdentity } from "@/lib/discord-oauth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!discordConfigured()) {
    return NextResponse.json({ available: false, signed_in: false });
  }
  const who = readIdentity(req);
  if (!who) return NextResponse.json({ available: true, signed_in: false });
  const status = await checkMembership(who.accessToken);
  return NextResponse.json(
    { available: true, signed_in: true, tag: who.tag, status },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function DELETE() {
  const res = NextResponse.json({ signed_in: false });
  res.cookies.set({ name: DISCORD_ID_COOKIE, value: "", path: "/", maxAge: 0 });
  return res;
}
