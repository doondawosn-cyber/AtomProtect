// app/dashboard/hubs/[id]/page.tsx
"use client";

import React, { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import ModularScriptUploader from "@/components/ModularScriptUploader";
import type { HubRecord, ScriptRecord, LoaderConfigRecord } from "@/lib/store";
import {
  ArrowLeft, Save, Trash2, ArrowUp, ArrowDown, Gamepad2, Search, Check, X, Copy,
} from "lucide-react";
import {
  Badge, Button, buttonClasses, Spinner, Card, CardHeader, CardBody,
  Field, Input, Select, Switch,
} from "@/components/ui";

type HubScript = ScriptRecord;

function thumbUrl(assetId: number | string) {
  return `https://www.roblox.com/asset-thumbnail/image?assetId=${assetId}&width=150&height=150&format=png`;
}

export default function HubEditorPage() {
  const params = useParams<{ id: string }>();
  const hubId = params.id;

  const [hub, setHub] = useState<HubRecord | null>(null);
  const [scripts, setScripts] = useState<HubScript[]>([]);
  const [loaderConfigs, setLoaderConfigs] = useState<LoaderConfigRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const [hubsRes, scriptsRes, configsRes] = await Promise.all([
        fetch("/api/hubs"),
        fetch(`/api/hubs/${hubId}/scripts`),
        fetch("/api/loader-configs"),
      ]);
      const hubsData = await hubsRes.json();
      const found = (hubsData.hubs || []).find((h: HubRecord) => h.id === hubId) || null;
      setHub(found);
      const scriptsData = await scriptsRes.json();
      setScripts(scriptsData.scripts || []);
      const configsData = await configsRes.json();
      setLoaderConfigs(configsData.configs || []);
    } catch (err) {
      console.error("Error loading hub", err);
    } finally {
      setLoading(false);
    }
  }, [hubId]);

  useEffect(() => { load(); }, [load]);

  const saveSettings = async () => {
    if (!hub) return;
    setSavingSettings(true);
    setSettingsMsg(null);
    try {
      const res = await fetch("/api/hubs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: hub.id,
          slug: hub.slug,
          name: hub.name,
          freeroam: hub.freeroam,
          loader_config_id: hub.loader_config_id || null,
          brand_name: hub.brand_name,
          brand_tag: hub.brand_tag,
          accent_a: hub.accent_a,
          accent_b: hub.accent_b,
          intro_enabled: hub.intro_enabled,
          is_active: hub.is_active,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");
      setHub(data.hub);
      setSettingsMsg("Saved.");
      setTimeout(() => setSettingsMsg(null), 2500);
    } catch (err) {
      setSettingsMsg(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSavingSettings(false);
    }
  };

  const loadstring = hub && typeof window !== "undefined"
    ? `loadstring(game:HttpGet("${window.location.protocol}//${window.location.host}/api/hub/${hub.slug}"))()`
    : "";

  const reorder = async (index: number, dir: -1 | 1) => {
    const next = [...scripts];
    const swap = index + dir;
    if (swap < 0 || swap >= next.length) return;
    [next[index], next[swap]] = [next[swap], next[index]];
    setScripts(next);
    await fetch(`/api/hubs/${hubId}/scripts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reorder", order: next.map((s, i) => ({ id: s.id, hub_order: i })) }),
    });
  };

  const removeScript = async (s: HubScript) => {
    if (!confirm(`Remove "${s.name}" from this hub? This permanently deletes the script.`)) return;
    const res = await fetch(`/api/hubs/${hubId}/scripts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "remove", script_id: s.id }),
    });
    const data = await res.json();
    if (res.ok) setScripts(data.scripts || []);
  };

  if (loading) {
    return <div className="flex items-center gap-2 p-10 text-body-sm text-fg-muted"><Spinner /> Loading hub...</div>;
  }
  if (!hub) {
    return (
      <div className="space-y-3 p-6">
        <p className="text-body-sm text-fg-muted">Hub not found.</p>
        <Link href="/dashboard/hubs" className={buttonClasses({ size: "sm", variant: "secondary" })}>
          <ArrowLeft /> Back to hubs
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 border-b border-line pb-3 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Link href="/dashboard/hubs" className={buttonClasses({ variant: "ghost", size: "xs", iconOnly: true })} aria-label="Back to hubs">
              <ArrowLeft />
            </Link>
            <h1 className="text-heading font-semibold text-fg">{hub.name}</h1>
            <span className="font-data text-caption text-fg-subtle">/{hub.slug}</span>
            {hub.freeroam ? <Badge>Freeroam</Badge> : <Badge tone="success">Key gated</Badge>}
          </div>
          {loadstring && (
            <div className="mt-2 flex items-center gap-1">
              <code className="block max-w-[420px] truncate rounded border border-line-subtle bg-surface px-1.5 font-data text-micro leading-5 text-fg-muted select-all">
                {loadstring}
              </code>
              <Button
                variant={copied ? "secondary" : "primary"}
                size="xs"
                onClick={() => { navigator.clipboard?.writeText(loadstring); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
              >
                {copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy"}
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Hub settings */}
      <Card>
        <CardHeader title="Hub settings" description="Theme, access and the auth loader used for the key prompt." />
        <CardBody className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Hub name" htmlFor="hub-name">
              <Input id="hub-name" value={hub.name} onChange={(e) => setHub({ ...hub, name: e.target.value })} />
            </Field>
            <Field label="Auth loader (key prompt theme)" htmlFor="hub-loader">
              <Select id="hub-loader" value={hub.loader_config_id || ""} onChange={(e) => setHub({ ...hub, loader_config_id: e.target.value || null })}>
                <option value="">Default</option>
                {loaderConfigs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Carousel brand" htmlFor="hub-brand">
              <Input id="hub-brand" value={hub.brand_name} onChange={(e) => setHub({ ...hub, brand_name: e.target.value })} />
            </Field>
            <Field label="Brand tag" htmlFor="hub-tag">
              <Input id="hub-tag" value={hub.brand_tag} onChange={(e) => setHub({ ...hub, brand_tag: e.target.value })} maxLength={8} />
            </Field>
            <Field label="Accent A" htmlFor="hub-accent-a">
              <div className="flex items-center gap-2">
                <input type="color" value={hub.accent_a} onChange={(e) => setHub({ ...hub, accent_a: e.target.value })} className="size-8 shrink-0 cursor-pointer rounded border border-line bg-transparent" aria-label="Accent A colour picker" />
                <Input id="hub-accent-a" value={hub.accent_a} onChange={(e) => setHub({ ...hub, accent_a: e.target.value })} />
              </div>
            </Field>
            <Field label="Accent B" htmlFor="hub-accent-b">
              <div className="flex items-center gap-2">
                <input type="color" value={hub.accent_b} onChange={(e) => setHub({ ...hub, accent_b: e.target.value })} className="size-8 shrink-0 cursor-pointer rounded border border-line bg-transparent" aria-label="Accent B colour picker" />
                <Input id="hub-accent-b" value={hub.accent_b} onChange={(e) => setHub({ ...hub, accent_b: e.target.value })} />
              </div>
            </Field>
          </div>

          <div className="flex flex-wrap gap-6">
            <Switch checked={hub.freeroam} onCheckedChange={(v) => setHub({ ...hub, freeroam: v })} label="Freeroam (no key)" description="Open the carousel with no auth prompt." />
            <Switch checked={hub.intro_enabled} onCheckedChange={(v) => setHub({ ...hub, intro_enabled: v })} label="Intro splash" description="Show the animated splash on open." />
            <Switch checked={hub.is_active} onCheckedChange={(v) => setHub({ ...hub, is_active: v })} label="Active" description="Inactive hubs refuse to load." />
          </div>

          <div className="flex items-center gap-2">
            <Button size="sm" onClick={saveSettings} disabled={savingSettings}>
              {savingSettings ? <Spinner /> : <Save />} Save settings
            </Button>
            {settingsMsg && <span className="text-caption text-fg-muted">{settingsMsg}</span>}
          </div>
        </CardBody>
      </Card>

      {/* Add scripts */}
      <Card>
        <CardHeader title="Add a script to this hub" description="Upload a modular Lua project. It becomes a hub-only member — no standalone loadstring. After upload, bind it to its game below." />
        <CardBody>
          <ModularScriptUploader
            loaderConfigs={loaderConfigs}
            hubId={hub.id}
            onScriptCreated={() => { void load(); }}
          />
        </CardBody>
      </Card>

      {/* Members */}
      <Card>
        <CardHeader
          title="Hub scripts"
          description="The carousel shows these in order. Bind each to the game it runs in so the hub can lock it correctly."
          actions={<span className="font-data text-caption text-fg-subtle">{scripts.length}</span>}
        />
        <CardBody className="space-y-3">
          {scripts.length === 0 ? (
            <p className="py-6 text-center text-body-sm text-fg-muted">No scripts in this hub yet. Upload one above.</p>
          ) : (
            scripts.map((s, i) => (
              <MemberEditor
                key={s.id}
                hubId={hub.id}
                script={s}
                index={i}
                total={scripts.length}
                onMoveUp={() => reorder(i, -1)}
                onMoveDown={() => reorder(i, 1)}
                onRemove={() => removeScript(s)}
                onSaved={(updated) => setScripts((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))}
              />
            ))
          )}
        </CardBody>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------------
// Per-member game-binding editor.
// ---------------------------------------------------------------------------------
function MemberEditor({
  hubId, script, index, total, onMoveUp, onMoveDown, onRemove, onSaved,
}: {
  hubId: string;
  script: HubScript;
  index: number;
  total: number;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onRemove: () => void;
  onSaved: (s: HubScript) => void;
}) {
  const [gameName, setGameName] = useState(script.game_name || "");
  const [placeInput, setPlaceInput] = useState((script.place_ids || []).join(", "));
  const [lobbyInput, setLobbyInput] = useState((script.lobby_place_ids || []).join(", "));
  const [universe, setUniverse] = useState(script.universe_id ? String(script.universe_id) : "");
  const [media, setMedia] = useState<number[]>((script.game_media || []).map((x) => Number(x)).filter(Boolean));
  const [matchOnly, setMatchOnly] = useState(script.match_only === true);
  const [override, setOverride] = useState<"inherit" | "free" | "gated">(script.freeroam_override || "inherit");
  const [fetching, setFetching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [maint, setMaint] = useState(script.is_maintenance === true);
  const [maintMsg, setMaintMsg] = useState(script.maintenance_message || "");
  const [maintSaving, setMaintSaving] = useState(false);
  const [maintNote, setMaintNote] = useState<string | null>(null);

  // Saves immediately (no "Save binding" needed): flips the card in the in-game hub right away.
  const saveMaintenance = async (on: boolean) => {
    setMaintSaving(true);
    setMaintNote(null);
    try {
      const res = await fetch(`/api/hubs/${hubId}/scripts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "maintenance", script_id: script.id, on, message: maintMsg }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't change maintenance mode");
      setMaint(on);
      const updated = (data.scripts || []).find((x: HubScript) => x.id === script.id);
      if (updated) onSaved(updated);
      setMaintNote(on ? "Maintenance on. The card is greyed out and can't be launched." : "Maintenance off. The card is live again.");
      setTimeout(() => setMaintNote(null), 3500);
    } catch (err) {
      setMaintNote(err instanceof Error ? err.message : "Couldn't change maintenance mode");
    } finally {
      setMaintSaving(false);
    }
  };
  const maintMsgDirty = maint && maintMsg.trim() !== (script.maintenance_message || "").trim();

  const parseIds =(s: string) => s.split(/[,\s]+/).map((x) => Number(x.trim())).filter((n) => Number.isFinite(n) && n > 0);

  const fetchGame = async () => {
    const first = parseIds(placeInput)[0];
    const q = first || placeInput.trim();
    if (!q) { setMsg("Enter a place id or link first."); return; }
    setFetching(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/roblox/game?place=${encodeURIComponent(String(q))}`);
      const data = await res.json();
      if (!data.ok) { setMsg(data.error || "Lookup failed — fill fields manually."); return; }
      if (data.name) setGameName(data.name);
      if (data.universeId) setUniverse(String(data.universeId));
      if (Array.isArray(data.media) && data.media.length) setMedia(data.media.map((x: any) => Number(x)).filter(Boolean));
      // Ensure the resolved place id is in the list.
      const ids = parseIds(placeInput);
      if (data.placeId && !ids.includes(data.placeId)) setPlaceInput([...ids, data.placeId].join(", "));
      setMsg("Fetched from Roblox.");
    } catch {
      setMsg("Lookup failed — fill fields manually.");
    } finally {
      setFetching(false);
    }
  };

  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/hubs/${hubId}/scripts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "bind",
          script_id: script.id,
          game_name: gameName || null,
          place_ids: parseIds(placeInput),
          lobby_place_ids: parseIds(lobbyInput),
          universe_id: universe ? Number(universe) : null,
          game_media: media,
          match_only: matchOnly,
          freeroam_override: override,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");
      const updated = (data.scripts || []).find((x: HubScript) => x.id === script.id);
      if (updated) onSaved(updated);
      setMsg("Binding saved.");
      setTimeout(() => setMsg(null), 2500);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`rounded-lg border bg-surface p-3 ${maint ? "border-warning/50" : "border-line"}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Gamepad2 className="size-4 text-fg-subtle" />
            <span className="font-medium text-fg">{script.name}</span>
            <span className="font-data text-caption text-fg-subtle">#{index + 1}</span>
            {maint && <Badge tone="warning" dot>Maintenance</Badge>}
            {override === "free" && <Badge>Keyless</Badge>}
            {override === "gated" && <Badge tone="success">Always gated</Badge>}
          </div>
        </div>
        <div className="flex items-center gap-0.5">
          <Button variant="ghost" size="xs" iconOnly disabled={index === 0} onClick={onMoveUp} aria-label="Move up"><ArrowUp /></Button>
          <Button variant="ghost" size="xs" iconOnly disabled={index === total - 1} onClick={onMoveDown} aria-label="Move down"><ArrowDown /></Button>
          <Button variant="ghost" size="xs" iconOnly onClick={onRemove} aria-label="Remove" className="hover:bg-danger/10 hover:text-danger-text"><Trash2 /></Button>
        </div>
      </div>

      {/* Maintenance: instant switch, independent of "Save binding" */}
      <div className={`mt-3 rounded-md border p-3 ${maint ? "border-warning/40 bg-warning/5" : "border-line"}`}>
        <div className="flex flex-wrap items-end gap-4">
          <Switch
            checked={maint}
            disabled={maintSaving}
            onCheckedChange={(v) => { void saveMaintenance(v); }}
            label="Maintenance mode"
            description="Greys this card out in the hub and blocks launching it. Applies right away."
          />
          <Field label="Message players see (optional)" htmlFor={`maint-${script.id}`} className="min-w-56 flex-1">
            <Input
              id={`maint-${script.id}`}
              value={maintMsg}
              maxLength={200}
              onChange={(e) => setMaintMsg(e.target.value)}
              placeholder={`${script.name} is under maintenance. Check back soon.`}
            />
          </Field>
          {maintMsgDirty && (
            <Button variant="secondary" size="sm" onClick={() => { void saveMaintenance(true); }} disabled={maintSaving}>
              {maintSaving ? <Spinner /> : <Save />} Update message
            </Button>
          )}
        </div>
        {maintNote && <p className="mt-2 text-caption text-fg-muted">{maintNote}</p>}
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Field label="Place id(s) or game link" htmlFor={`place-${script.id}`} hint="Comma-separated. Paste a roblox.com/games link and Fetch.">
          <div className="flex items-center gap-2">
            <Input id={`place-${script.id}`} value={placeInput} onChange={(e) => setPlaceInput(e.target.value)} placeholder="123456789, https://roblox.com/games/..." />
            <Button variant="secondary" size="sm" onClick={fetchGame} disabled={fetching}>
              {fetching ? <Spinner /> : <Search />} Fetch
            </Button>
          </div>
        </Field>
        <Field label="Game name" htmlFor={`game-${script.id}`}>
          <Input id={`game-${script.id}`} value={gameName} onChange={(e) => setGameName(e.target.value)} placeholder="Shown on the card" />
        </Field>
        <Field label="Universe id" htmlFor={`universe-${script.id}`} hint="Matches a whole universe (any place in the game).">
          <Input id={`universe-${script.id}`} value={universe} onChange={(e) => setUniverse(e.target.value.replace(/[^0-9]/g, ""))} placeholder="Optional" />
        </Field>
        <Field label="Lobby place id(s)" htmlFor={`lobby-${script.id}`} hint="Shown as MATCH ONLY — script runs in a match, not the lobby.">
          <Input id={`lobby-${script.id}`} value={lobbyInput} onChange={(e) => setLobbyInput(e.target.value)} placeholder="Optional" />
        </Field>
      </div>

      {/* Screenshots */}
      <div className="mt-3">
        <div className="mb-1 flex items-center justify-between">
          <span className="text-caption text-fg-muted">Carousel screenshots ({media.length})</span>
          {media.length > 0 && (
            <Button variant="ghost" size="xs" onClick={() => setMedia([])}>Clear</Button>
          )}
        </div>
        {media.length === 0 ? (
          <p className="text-caption text-fg-subtle">None yet — Fetch pulls the game's store screenshots, or the card falls back to the game icon.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {media.map((id, mi) => (
              <div key={`${id}-${mi}`} className="group relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={thumbUrl(id)} alt="" className="size-16 rounded border border-line object-cover" loading="lazy" />
                <div className="absolute inset-x-0 bottom-0 flex justify-between bg-black/50 opacity-0 transition group-hover:opacity-100">
                  <button type="button" className="px-1 text-micro text-white disabled:opacity-30" disabled={mi === 0} onClick={() => { const n = [...media]; [n[mi - 1], n[mi]] = [n[mi], n[mi - 1]]; setMedia(n); }}>◀</button>
                  <button type="button" className="px-1 text-micro text-white" onClick={() => setMedia(media.filter((_, j) => j !== mi))}><X className="inline size-3" /></button>
                  <button type="button" className="px-1 text-micro text-white disabled:opacity-30" disabled={mi === media.length - 1} onClick={() => { const n = [...media]; [n[mi + 1], n[mi]] = [n[mi], n[mi + 1]]; setMedia(n); }}>▶</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-4">
        <Field label="Key requirement" htmlFor={`override-${script.id}`} className="w-44">
          <Select id={`override-${script.id}`} value={override} onChange={(e) => setOverride(e.target.value as "inherit" | "free" | "gated")}>
            <option value="inherit">Inherit from hub</option>
            <option value="free">Keyless (free)</option>
            <option value="gated">Always require key</option>
          </Select>
        </Field>
        <Switch checked={matchOnly} onCheckedChange={setMatchOnly} label="Match-only hint" description="Flag lobby/match split on the card." />
        <div className="ml-auto flex items-center gap-2">
          {msg && <span className="text-caption text-fg-muted">{msg}</span>}
          <Button size="sm" onClick={save} disabled={saving}>
            {saving ? <Spinner /> : <Save />} Save binding
          </Button>
        </div>
      </div>
    </div>
  );
}
