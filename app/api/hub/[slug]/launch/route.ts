// app/api/hub/[slug]/launch/route.ts
// Per-script, on-demand launch for a hub. The in-game carousel POSTs here when a card is
// tapped. Authorizes the request against the hub session (or key) and returns that single
// script's protected payload, RC4-encrypted for this session — or plaintext for an open
// (freeroam / free-override) launch where no session key material exists.
import { NextRequest, NextResponse } from "next/server";
import { dbService, type HubRecord, type ScriptRecord } from "@/lib/store";
import { getClientIp, normalizeIp } from "@/lib/ip";
import { encryptSessionPayload } from "@/lib/crypto-util";
import { getHubScriptPayload } from "@/lib/hub-delivery";

export const dynamic = "force-dynamic";

/** Effective per-script "open" (keyless) flag: free override, or inherit a freeroam hub. */
function scriptIsOpen(hub: HubRecord, s: ScriptRecord): boolean {
  const o = s.freeroam_override || "inherit";
  if (o === "free") return true;
  if (o === "gated") return false;
  return hub.freeroam === true;
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9_-]{1,64}$/i.test(slug)) {
    return NextResponse.json({ error: "Invalid hub slug." }, { status: 400 });
  }

  const requestIp = normalizeIp(getClientIp(req));
  // Light per-IP throttle on launches.
  if (!(await dbService.rateLimit("hub-launch", requestIp, 60, 60))) {
    return NextResponse.json({ error: "Too many requests." }, { status: 429, headers: { "Retry-After": "60" } });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const scriptId = typeof body.script_id === "string" ? body.script_id.trim() : "";
  const sess = typeof body.session === "string" ? body.session.trim() : "";
  const keyStr = typeof body.key === "string" ? body.key.trim() : "";
  const nonce =
    typeof body.nonce === "string" && body.nonce.length > 0 && body.nonce.length <= 128
      ? body.nonce
      : Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  if (!scriptId) {
    return NextResponse.json({ error: "script_id required." }, { status: 400 });
  }

  const hub = await dbService.getHubBySlug(slug.toLowerCase());
  if (!hub || hub.is_active === false) {
    return NextResponse.json({ error: "Hub not found." }, { status: 404 });
  }

  const script = await dbService.getScriptBySlug(scriptId);
  // CROSS-HUB GUARD: the requested script must actually belong to this hub.
  if (!script || script.hub_id !== hub.id) {
    return NextResponse.json({ error: "Script is not part of this hub." }, { status: 404 });
  }
  if (script.is_active === false) {
    return NextResponse.json({ error: "Script is disabled." }, { status: 403 });
  }
  if (script.is_maintenance) {
    return NextResponse.json(
      { error: script.maintenance_message || "This script is under maintenance." },
      { status: 403 }
    );
  }

  const open = scriptIsOpen(hub, script);

  // Authorize gated launches: a valid session for THIS script (or a legacy hub-wide session),
  // bound to the request IP, or a valid key scoped to this script ('all', the script id, or
  // the legacy hub id). Keys are per game, so a key for one game never unlocks another.
  if (!open) {
    let authorized = false;
    const scopeOk = (sid: string | null | undefined) =>
      sid === script.id || sid === hub.id || sid === "all";

    if (sess) {
      const active = await dbService.getSessionById(sess);
      if (
        active &&
        (active.script_id === script.id || active.script_id === hub.id) &&
        active.status === "active" &&
        active.ip_address &&
        normalizeIp(active.ip_address) === requestIp
      ) {
        authorized = true;
      }
    }

    if (!authorized && keyStr && /^[A-Za-z0-9_-]{6,64}$/.test(keyStr)) {
      const vk = await dbService.getKeyByString(keyStr.toUpperCase());
      const reqHwid = (req.headers.get("x-hwid") || "").trim();
      const deviceOk = vk?.bound_hwid
        ? reqHwid === vk.bound_hwid
        : Boolean(vk?.claimed_ip && normalizeIp(vk.claimed_ip) === requestIp);
      if (
        vk &&
        vk.status === "active" &&
        scopeOk(vk.script_id) &&
        (!vk.expires_at || new Date(vk.expires_at).getTime() > Date.now()) &&
        deviceOk
      ) {
        authorized = true;
      }
    }

    if (!authorized) {
      return NextResponse.json(
        { error: "Unauthorized. A valid key for this script is required to launch it." },
        { status: 401 }
      );
    }
  }

  const payload = await getHubScriptPayload(script);
  if (!payload) {
    return NextResponse.json({ error: "Script payload not available." }, { status: 404 });
  }

  // Encrypt when the client holds a session (the secret must match the session string the
  // client will decrypt with). An open launch with no session gets the payload in the clear.
  if (sess) {
    const secretKey = `${sess}_${keyStr}_${nonce}`;
    const { encryptedHex, signature } = encryptSessionPayload(payload, secretKey, nonce);
    return NextResponse.json(
      { encrypted_payload: encryptedHex, payload_signature: signature, nonce },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  return NextResponse.json({ payload }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
