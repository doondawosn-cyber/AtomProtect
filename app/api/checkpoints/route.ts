// app/api/checkpoints/route.ts
import { NextRequest, NextResponse } from "next/server";
import { publicError } from "@/lib/http-errors";
import { dbService } from "@/lib/store";
import { isAuthenticated } from "@/lib/auth";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const scriptSlug = searchParams.get("script_slug") || searchParams.get("script");
    let scriptId = searchParams.get("script_id") || "";

    let targetScript = null;
    if (scriptSlug) {
      targetScript = await dbService.getScriptMetaBySlug(scriptSlug);
      if (targetScript) {
        scriptId = targetScript.id;
      }
    } else if (scriptId && scriptId !== "all") {
      const allScripts = await dbService.getScriptsLite();
      targetScript = allScripts.find((s) => s.id === scriptId) || null;
    }

    // Auto-resolve active script if no specific script or target is identified
    if (!targetScript && (!scriptId || scriptId === "")) {
      const allScripts = await dbService.getScriptsLite();
      const active = allScripts.filter((s) => s.is_active !== false);
      const preferred =
        active.find((s) => s.slug === "rivals" || s.slug === "atomware-hub" || s.name.toLowerCase().includes("atom")) ||
        active[active.length - 1] ||
        active[0];
      if (preferred) {
        targetScript = preferred;
        scriptId = preferred.id;
      }
    }

    const allForScript = await dbService.getCheckpoints(scriptId || undefined);
    // Work.ink link IDs are admin-only detail.
    const isAdmin = await isAuthenticated();
    const checkpoints = isAdmin ? allForScript : allForScript.map(({ workink_link_id: _l, ...cp }) => (void _l, cp));
    const profile = await dbService.getCreatorProfile();

    return NextResponse.json({
      checkpoints,
      profile,
      script: targetScript ? { id: targetScript.id, name: targetScript.name, slug: targetScript.slug } : null,
    });
  } catch (err: unknown) {
    const message = publicError(err, "Error fetching checkpoints");
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized. Admin session required." }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { id, script_id, title, url, duration_seconds, order } = body;

    if (!title || !title.trim()) {
      return NextResponse.json({ error: "Checkpoint title is required." }, { status: 400 });
    }
    if (!url || typeof url !== "string" || !url.trim()) {
      return NextResponse.json({ error: "Checkpoint destination URL is required." }, { status: 400 });
    }
    // Players are redirected to this URL, so only real web links are accepted.
    let parsedUrl: URL | null = null;
    try {
      parsedUrl = new URL(url.trim());
    } catch {
      parsedUrl = null;
    }
    if (!parsedUrl || (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:")) {
      return NextResponse.json({ error: "Checkpoint URL must start with https:// (or http://)." }, { status: 400 });
    }

    const host = parsedUrl.hostname.toLowerCase();
    const isWorkinkHost = /(^|\.)work\.ink$/.test(host) || /(^|\.)workink\.net$/.test(host);
    const isWorkink = isWorkinkHost || Number(duration_seconds) === 0;
    // A Work.ink step can only be completed by a Work.ink completion token, so its link must be a
    // real Work.ink link (a 0-second "Work.ink" step pointing anywhere else could never be finished).
    if (isWorkink && !isWorkinkHost) {
      return NextResponse.json(
        { error: "Work.ink checkpoints need a Work.ink link (https://work.ink/...). For other sites, use a timed checkpoint." },
        { status: 400 }
      );
    }
    const duration = isWorkink ? 0 : Math.max(1, Number(duration_seconds) || 5);
    const orderNum = Number(order) || 1;

    // The checkpoint must belong to a real script (or the shared "all" set).
    const targetScriptId = typeof script_id === "string" && script_id.trim() ? script_id.trim() : "all";
    if (targetScriptId !== "all") {
      const scripts = await dbService.getScriptsLite();
      if (!scripts.some((s) => s.id === targetScriptId)) {
        return NextResponse.json({ error: "That script no longer exists. Pick a script and save again." }, { status: 400 });
      }
    }

    // Work.ink link binding (migration 005). Keep the learned link unless the admin sets/clears it,
    // and forget it when the checkpoint's URL changes (a different Work.ink link has a different id).
    const existing = id ? (await dbService.getAllCheckpoints()).find((cp) => cp.id === id) : undefined;
    let workinkLinkId: number | null = null;
    if (isWorkink) {
      if (body.workink_link_id === null || body.workink_link_id === "") {
        workinkLinkId = null;
      } else if (body.workink_link_id !== undefined) {
        const n = Number(body.workink_link_id);
        if (!Number.isSafeInteger(n) || n <= 0) {
          return NextResponse.json({ error: "Work.ink link ID must be a positive whole number." }, { status: 400 });
        }
        workinkLinkId = n;
      } else if (existing && existing.url === url.trim()) {
        workinkLinkId = existing.workink_link_id ?? null;
      }
    }

    const saved = await dbService.saveCheckpoint({
      id: id || undefined,
      script_id: targetScriptId,
      title: title.trim(),
      url: url.trim(),
      duration_seconds: duration,
      order: orderNum,
      workink_link_id: workinkLinkId,
    });

    void dbService.audit("settings.checkpoint_save", { target: saved.id, details: { title: saved.title } });
    return NextResponse.json({ success: true, checkpoint: saved });
  } catch (err: unknown) {
    const message = publicError(err, "Error saving checkpoint");
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  if (!(await isAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized. Admin session required." }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing checkpoint id." }, { status: 400 });
    }

    const deleted = await dbService.deleteCheckpoint(id);
    void dbService.audit("settings.checkpoint_delete", { target: id });
    return NextResponse.json({ success: deleted });
  } catch (err: unknown) {
    const message = publicError(err, "Error deleting checkpoint");
    return NextResponse.json({ error: message, success: false }, { status: 500 });
  }
}
