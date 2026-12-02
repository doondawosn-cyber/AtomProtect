// app/api/hubs/route.ts
// Admin CRUD for hubs. GET list, POST create/update, DELETE ?id=.
import { NextRequest, NextResponse } from "next/server";
import { dbService } from "@/lib/store";
import { isAuthenticated } from "@/lib/auth";
import { invalidateHubUiCache } from "@/lib/hub-delivery";

export async function GET() {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized. Admin session required." }, { status: 401 });
  }
  const hubs = await dbService.getHubs();
  // Attach a lightweight member count for the list view.
  const withCounts = await Promise.all(
    hubs.map(async (h) => ({ ...h, script_count: (await dbService.getHubScripts(h.id)).length }))
  );
  return NextResponse.json({ hubs: withCounts });
}

export async function POST(req: NextRequest) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized. Admin session required." }, { status: 401 });
  }
  try {
    const body = await req.json();
    const hub = await dbService.saveHub({
      id: body.id,
      slug: body.slug,
      name: body.name,
      freeroam: body.freeroam === true,
      loader_config_id: body.loader_config_id ?? null,
      brand_name: body.brand_name,
      brand_tag: body.brand_tag,
      accent_a: body.accent_a,
      accent_b: body.accent_b,
      intro_enabled: body.intro_enabled !== false,
      is_active: body.is_active !== false,
    });
    invalidateHubUiCache(hub.slug);
    void dbService.audit(body.id ? "hubs.update" : "hubs.create", { target: hub.id, details: { slug: hub.slug } });
    return NextResponse.json({ success: true, hub });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Error saving hub";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized. Admin session required." }, { status: 401 });
  }
  const { searchParams } = new URL(req.url);
  const id = (searchParams.get("id") || "").trim();
  if (!id) return NextResponse.json({ error: "Hub id required." }, { status: 400 });
  const hub = await dbService.getHubById(id);
  await dbService.deleteHub(id);
  if (hub) invalidateHubUiCache(hub.slug);
  void dbService.audit("hubs.delete", { target: id });
  return NextResponse.json({ success: true });
}
