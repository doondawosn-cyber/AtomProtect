// app/dashboard/hubs/page.tsx
"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { HubRecord } from "@/lib/store";
import { Copy, Check, Trash2, Plus, Settings2, ExternalLink } from "lucide-react";
import {
  Badge,
  Button,
  buttonClasses,
  Spinner,
  Modal,
  Field,
  Input,
  Switch,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
  TableToolbar,
} from "@/components/ui";

type HubWithCount = HubRecord & { script_count?: number };

export default function HubsPage() {
  const router = useRouter();
  const [hubs, setHubs] = useState<HubWithCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", slug: "", freeroam: false });

  const fetchHubs = async () => {
    try {
      const res = await fetch("/api/hubs");
      const data = await res.json();
      setHubs(data.hubs || []);
    } catch (err) {
      console.error("Error loading hubs", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHubs();
  }, []);

  const getLoadstring = (slug: string) => {
    if (typeof window === "undefined") return "";
    return `loadstring(game:HttpGet("${window.location.protocol}//${window.location.host}/api/hub/${slug}"))()`;
  };

  const copyLoadstring = (id: string, slug: string) => {
    navigator.clipboard?.writeText(getLoadstring(slug));
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleCreate = async () => {
    setError(null);
    if (!form.name.trim()) {
      setError("Hub name is required.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/hubs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          slug: form.slug.trim() || form.name.toLowerCase().replace(/[^a-z0-9_-]/g, "-"),
          freeroam: form.freeroam,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not create hub");
      setCreating(false);
      setForm({ name: "", slug: "", freeroam: false });
      router.push(`/dashboard/hubs/${data.hub.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create hub");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (hub: HubWithCount) => {
    if (!confirm(`Delete hub "${hub.name}"? This permanently removes the hub and all of its member scripts.`)) return;
    try {
      await fetch(`/api/hubs?id=${hub.id}`, { method: "DELETE" });
      setHubs((prev) => prev.filter((h) => h.id !== hub.id));
    } catch (err) {
      console.error("Error deleting hub", err);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 border-b border-line pb-3 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <h1 className="text-heading font-semibold text-fg">Hubs</h1>
          <p className="mt-0.5 text-body-sm text-fg-muted">
            One container, many scripts — each bound to a game — behind a single in-game carousel. Members have no
            standalone loadstring; the hub is the only way in.
          </p>
        </div>
        <Button size="sm" onClick={() => { setError(null); setCreating(true); }}>
          <Plus />
          New hub
        </Button>
      </div>

      <div>
        <TableToolbar className="justify-between">
          <div className="flex items-baseline gap-2">
            <h2 className="text-title font-semibold text-fg">Your hubs</h2>
            <span className="font-data text-caption text-fg-subtle">{hubs.length}</span>
          </div>
        </TableToolbar>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Hub</TableHead>
              <TableHead>Access</TableHead>
              <TableHead align="right">Scripts</TableHead>
              <TableHead>Loadstring</TableHead>
              <TableHead align="right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <tr>
                <td colSpan={5} className="px-3 py-10 text-center text-body-sm text-fg-muted">
                  <span className="inline-flex items-center gap-2"><Spinner /> Loading hubs...</span>
                </td>
              </tr>
            ) : hubs.length === 0 ? (
              <TableEmpty
                colSpan={5}
                title="No hubs yet"
                description="Create a hub, then add scripts and bind each to its Roblox game."
              />
            ) : (
              hubs.map((h) => (
                <TableRow key={h.id}>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-fg">{h.name}</span>
                      <span className="font-data text-caption text-fg-subtle">/{h.slug}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    {h.freeroam ? <Badge>Freeroam</Badge> : <Badge tone="success">Key gated</Badge>}
                    {h.is_active === false && <Badge tone="warning" className="ml-1">Inactive</Badge>}
                  </TableCell>
                  <TableCell mono align="right">{h.script_count ?? 0}</TableCell>
                  <TableCell className="py-1">
                    <div className="flex items-center gap-1">
                      <code className="block max-w-[260px] truncate rounded border border-line-subtle bg-surface px-1.5 font-data text-micro leading-5 text-fg-muted select-all">
                        {getLoadstring(h.slug)}
                      </code>
                      <Button
                        variant={copiedId === h.id ? "secondary" : "primary"}
                        size="xs"
                        onClick={() => copyLoadstring(h.id, h.slug)}
                      >
                        {copiedId === h.id ? <Check /> : <Copy />}
                        {copiedId === h.id ? "Copied" : "Copy"}
                      </Button>
                    </div>
                  </TableCell>
                  <TableCell align="right">
                    <div className="flex items-center justify-end gap-0.5">
                      <Link
                        href={`/dashboard/hubs/${h.id}`}
                        className={buttonClasses({ variant: "ghost", size: "xs" })}
                      >
                        <Settings2 />
                        Edit
                      </Link>
                      <a
                        href={`/api/hub/${h.slug}`}
                        target="_blank"
                        rel="noreferrer"
                        className={buttonClasses({ variant: "ghost", size: "xs", iconOnly: true })}
                        title="Inspect hub loader code"
                        aria-label="Inspect hub loader code"
                      >
                        <ExternalLink />
                      </a>
                      <Button
                        variant="ghost"
                        size="xs"
                        iconOnly
                        onClick={() => handleDelete(h)}
                        title="Delete hub"
                        aria-label="Delete hub"
                        className="hover:bg-danger/10 hover:text-danger-text"
                      >
                        <Trash2 />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Modal
        open={creating}
        onClose={() => !saving && setCreating(false)}
        title="New hub"
        description="Give the hub a name and URL slug. You can add scripts and set the theme next."
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setCreating(false)} disabled={saving}>Cancel</Button>
            <Button size="sm" onClick={handleCreate} disabled={saving}>
              {saving ? <Spinner /> : <Plus />}
              Create hub
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {error && <p className="rounded-md border border-danger/30 bg-danger/10 px-2.5 py-1.5 text-body-sm text-danger-text">{error}</p>}
          <Field label="Hub name" htmlFor="new-hub-name">
            <Input id="new-hub-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="My Universal Hub" autoFocus />
          </Field>
          <Field label="URL slug" htmlFor="new-hub-slug" hint="Lowercase letters, numbers, - and _. Used in the loadstring URL.">
            <Input
              id="new-hub-slug"
              value={form.slug}
              onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase().replace(/[^a-z0-9_-]/g, "-") })}
              placeholder={form.name ? form.name.toLowerCase().replace(/[^a-z0-9_-]/g, "-") : "my-universal-hub"}
            />
          </Field>
          <Switch
            checked={form.freeroam}
            onCheckedChange={(v) => setForm({ ...form, freeroam: v })}
            label="Freeroam (no key)"
            description="Open straight into the carousel with no auth prompt. You can override per-script later."
          />
        </div>
      </Modal>
    </div>
  );
}
