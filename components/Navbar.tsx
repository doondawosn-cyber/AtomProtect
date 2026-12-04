"use client";

import React from "react";
import Link from "next/link";
import { Key, MessageSquare } from "lucide-react";
import ClaimScriptModal, { ScriptSummary } from "./ClaimScriptModal";
import { Badge, Logo, buttonClasses } from "@/components/ui";
import { cn, focusRing } from "@/lib/utils";

interface Props {
  scripts?: ScriptSummary[];
  discordUrl?: string;
  /** Overall status from the status page ("operational", "degraded", ...). Omitted = no badge. */
  status?: string;
}

const navLink = cn(
  "rounded-sm text-body-sm text-fg-muted transition-colors duration-100 hover:text-fg",
  focusRing,
);

// Was a hardcoded green "Systems normal" badge, shown even during an outage.
const STATUS_BADGE: Record<string, { label: string; tone: "success" | "warning" | "danger" | "accent" }> = {
  operational: { label: "All systems normal", tone: "success" },
  maintenance: { label: "Maintenance", tone: "accent" },
  degraded: { label: "Degraded", tone: "warning" },
  partial_outage: { label: "Partial outage", tone: "warning" },
  major_outage: { label: "Major outage", tone: "danger" },
};

export default function Navbar({ scripts, discordUrl = "https://discord.gg/Ecdp5sBhcz", status }: Props) {
  const badge = status ? STATUS_BADGE[status] : undefined;
  return (
    <header className="sticky top-0 z-40 border-b border-line/70 bg-canvas/80 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex items-center gap-4">
          <Link href="/" className={cn("rounded-md", focusRing)} aria-label="AtomProtect home">
            <Logo size="md" />
          </Link>
          {badge && (
            <Link href="/status" className={cn("hidden rounded md:inline-flex", focusRing)}>
              <Badge tone={badge.tone} dot>
                {badge.label}
              </Badge>
            </Link>
          )}
        </div>

        {/* Absolute links so they also work from /claim and /hubs (they used to be bare #anchors). */}
        <nav aria-label="Site" className="hidden items-center gap-6 lg:flex">
          <Link href="/#how" className={navLink}>
            Get a key
          </Link>
          <Link href="/#scripts" className={navLink}>
            Scripts
          </Link>
          <Link href="/#protection" className={navLink}>
            Protection
          </Link>
          <Link href="/status" className={navLink}>
            Status
          </Link>
        </nav>

        <div className="flex items-center gap-2">
          <a
            href={discordUrl}
            target="_blank"
            rel="noreferrer"
            className={buttonClasses({ variant: "ghost", size: "sm", className: "hidden sm:inline-flex" })}
          >
            <MessageSquare />
            <span>Discord</span>
          </a>

          {scripts ? (
            <ClaimScriptModal scripts={scripts} buttonText="Get a key" variant="primary" size="sm" />
          ) : (
            <Link href="/claim" className={buttonClasses({ variant: "primary", size: "sm" })}>
              <Key />
              <span>Get a key</span>
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
