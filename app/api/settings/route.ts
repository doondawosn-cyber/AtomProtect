// app/api/settings/route.ts
import { NextRequest, NextResponse } from "next/server";
import { dbService } from "@/lib/store";
import { isAuthenticated } from "@/lib/auth";

export async function GET() {
  const settings = await dbService.getSettings();
  const authed = (await isAuthenticated());

  // If not authenticated admin, redact sensitive discord tokens and secrets
  if (!authed) {
    const sanitized = {
      claim_method: settings.claim_method || "checkpoints",
      checkpoint_delay_seconds: settings.checkpoint_delay_seconds ?? 5,
      discord_invite_url: settings.discord_invite_url || "https://discord.gg/Ecdp5sBhcz",
      vpn_detection_enabled: Boolean(settings.vpn_detection_enabled),
      tos_content: settings.tos_content || "",
    };
    return NextResponse.json({ settings: sanitized });
  }

  return NextResponse.json({ settings });
}

export async function POST(req: NextRequest) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized. Admin session required." }, { status: 401 });
  }

  try {
    const body = await req.json();

    // The invite is shown on the public homepage, hubs pages and claim page, so only accept a real
    // Discord invite (https on discord.gg / discord.com/invite). Blank falls back to the default.
    if (body && typeof body.discord_invite_url === "string") {
      const raw = body.discord_invite_url.trim();
      if (raw) {
        let ok = false;
        try {
          const u = new URL(raw);
          const host = u.hostname.toLowerCase();
          const code = host === "discord.gg" ? u.pathname.slice(1) : u.pathname.replace(/^\/invite\//, "");
          ok =
            u.protocol === "https:" &&
            (host === "discord.gg" || ((host === "discord.com" || host === "www.discord.com") && u.pathname.startsWith("/invite/"))) &&
            /^[A-Za-z0-9-]{2,32}$/.test(code);
        } catch {
          ok = false;
        }
        if (!ok) {
          return NextResponse.json(
            { error: "Discord link must be an invite like https://discord.gg/yourcode" },
            { status: 400 },
          );
        }
      }
      body.discord_invite_url = raw;
    }

    const updated = await dbService.saveSettings(body);
    void dbService.audit("settings.save", { details: { fields: Object.keys(body || {}) } });
    return NextResponse.json({ success: true, settings: updated });
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : "Error saving settings";
    return NextResponse.json({ error: errorMsg }, { status: 500 });
  }
}
