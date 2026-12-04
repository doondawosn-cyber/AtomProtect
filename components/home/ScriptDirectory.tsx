"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Check, Copy, Layers, MessageSquare } from "lucide-react";
import { buttonClasses } from "@/components/ui";
import { cn, focusRing } from "@/lib/utils";

export interface DirectoryEntry {
  kind: "hub" | "script";
  id: string;
  name: string;
  slug: string;
  /** Hubs: number of games. */
  count?: number;
  /** Scripts: false = runs without a key. */
  needsKey?: boolean;
}

function CopyLoadstring({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-md border border-accent/15 bg-pool/70 py-1 pl-3 pr-1">
      <code className="min-w-0 flex-1 truncate font-data text-caption text-lead" title={code}>
        {code}
      </code>
      <button
        type="button"
        onClick={copy}
        aria-label={copied ? "Loadstring copied" : "Copy loadstring"}
        className={cn(
          "inline-flex h-7 shrink-0 items-center gap-1.5 rounded px-2 text-caption font-medium transition-colors",
          copied ? "bg-success/15 text-success-text" : "text-fg-muted hover:bg-accent/10 hover:text-fg",
          focusRing,
        )}
      >
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
}

export default function ScriptDirectory({
  entries,
  origin,
  discordUrl,
}: {
  entries: DirectoryEntry[];
  origin: string;
  discordUrl: string;
}) {
  if (entries.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-accent/25 px-6 py-12 text-center">
        <p className="text-title font-semibold text-fg">No scripts are live right now</p>
        <p className="mx-auto mt-1 max-w-sm text-body-sm text-lead">New releases are announced in the Discord first.</p>
        <a href={discordUrl} target="_blank" rel="noreferrer" className={cn(buttonClasses({ variant: "secondary" }), "mt-5")}>
          <MessageSquare />
          <span>Join the Discord</span>
        </a>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-accent/10 overflow-hidden rounded-xl border border-accent/15 bg-shield/40">
      {entries.map((e) => {
        const code =
          e.kind === "hub"
            ? `loadstring(game:HttpGet("${origin}/api/hub/${e.slug}"))()`
            : `loadstring(game:HttpGet("${origin}/api/loader/${e.slug}"))()`;
        return (
          <li key={e.id} className="grid gap-3 px-4 py-4 sm:px-5 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] md:items-center md:gap-6">
            <div className="min-w-0">
              <p className="flex items-center gap-2 truncate text-title font-semibold text-fg">
                {e.kind === "hub" && <Layers className="size-4 shrink-0 text-accent-text" aria-hidden />}
                <span className="truncate">{e.name}</span>
              </p>
              <p className="mt-0.5 text-caption text-lead">
                {e.kind === "hub"
                  ? `Hub with ${e.count} ${e.count === 1 ? "game" : "games"}, one key per game`
                  : e.needsKey === false
                    ? "No key needed"
                    : "Needs a key"}
              </p>
            </div>

            <CopyLoadstring code={code} />

            {e.kind === "hub" ? (
              <Link href={`/hubs/${encodeURIComponent(e.slug)}`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
                See games
              </Link>
            ) : e.needsKey === false ? (
              <span className="hidden md:block md:w-[5.5rem]" aria-hidden />
            ) : (
              <Link href={`/claim?script=${encodeURIComponent(e.slug)}`} className={buttonClasses({ variant: "primary", size: "sm" })}>
                Get a key
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}
