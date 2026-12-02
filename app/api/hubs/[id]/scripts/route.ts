// app/api/hubs/[id]/scripts/route.ts
// Admin management of a hub's member scripts: list, bind-to-game, reorder, remove.
import { NextRequest, NextResponse } from "next/server";
import { dbService } from "@/lib/store";
import { isAuthenticated } from "@/lib/auth";
import { invalidateHubUiCache } from "@/lib/hub-delivery";

async function resolveHub(id: string) {
  return dbService.getHubById(id);
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized. Admin session required." }, { status: 401 });
  }
  const { id } = await params;
  const hub = await resolveHub(id);
  if (!hub) return NextResponse.json({ error: "Hub not found." }, { status: 404 });
  const scripts = await dbService.getHubScripts(hub.id);
  return NextResponse.json({ scripts });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized. Admin session required." }, { status: 401 });
  }
  const { id } = await params;
  const hub = await resolveHub(id);
  if (!hub) return NextResponse.json({ error: "Hub not found." }, { status: 404 });

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const action = body.action;

  // Confirm a script actually belongs to this hub before mutating it.
  const members = await dbService.getHubScripts(hub.id);
  const memberIds = new Set(members.map((m) => m.id));

  try {
    if (action === "bind") {
      const scriptId = String(body.script_id || "");
      if (!memberIds.has(scriptId)) {
        return NextResponse.json({ error: "Script is not part of this hub." }, { status: 404 });
      }
      const toNums = (v: any) =>
        Array.isArray(v) ? v.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0) : undefined;
      await dbService.setScriptGameBinding(scriptId, {
        game_name: body.game_name !== undefined ? body.game_name : undefined,
        place_ids: toNums(body.place_ids),
        lobby_place_ids: toNums(body.lobby_place_ids),
        universe_id: body.universe_id !== undefined ? (body.universe_id ? Number(body.universe_id) : null) : undefined,
        game_media: Array.isArray(body.game_media)
          ? body.game_media.map((x: any) => Number(x)).filter((n: number) => Number.isFinite(n) && n > 0)
          : undefined,
        match_only: body.match_only !== undefined ? body.match_only === true : undefined,
        freeroam_override: ["inherit", "free", "gated"].includes(body.freeroam_override) ? body.freeroam_override : undefined,
        hub_order: body.hub_order !== undefined ? Number(body.hub_order) : undefined,
      });
    } else if (action === "maintenance") {
      // Instant per-script maintenance switch. While on, the carousel greys the card out and
      // the launch / verify routes refuse it.
      const scriptId = String(body.script_id || "");
      if (!memberIds.has(scriptId)) {
        return NextResponse.json({ error: "Script is not part of this hub." }, { status: 404 });
      }
      const on = body.on === true;
      const message =
        typeof body.message === "string" && body.message.trim() ? body.message.trim().slice(0, 200) : null;
      await dbService.setScriptGameBinding(scriptId, {
        is_maintenance: on,
        ...(body.message !== undefined ? { maintenance_message: message } : {}),
      });
      void dbService.audit(on ? "hubs.maintenance_on" : "hubs.maintenance_off", {
        target: hub.id,
        details: { script_id: scriptId },
      });
    } else if (action === "reorder") {
      const orderArr: { id: string; hub_order: number }[] = Array.isArray(body.order) ? body.order : [];
      for (const o of orderArr) {
        if (memberIds.has(o.id)) {
          await dbService.setScriptGameBinding(o.id, { hub_order: Number(o.hub_order) || 0 });
        }
      }
    } else if (action === "remove") {
      const scriptId = String(body.script_id || "");
      if (!memberIds.has(scriptId)) {
        return NextResponse.json({ error: "Script is not part of this hub." }, { status: 404 });
      }
      await dbService.deleteScript(scriptId);
      void dbService.audit("hubs.remove_script", { target: hub.id, details: { script_id: scriptId } });
    } else {
      return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }

    invalidateHubUiCache(hub.slug);
    const scripts = await dbService.getHubScripts(hub.id);
    return NextResponse.json({ success: true, scripts });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Error updating hub scripts";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
