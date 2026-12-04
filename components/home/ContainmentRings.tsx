"use client";

// "Protection" section: the layers around a script, drawn as concentric containment shells.
// Choosing a layer in the list lights up its ring.

import React, { useState } from "react";
import { cn, focusRing } from "@/lib/utils";

const LAYERS = [
  {
    title: "Checkpoints",
    body: "Keys come from a short checkpoint run. Our server times every step itself and checks a proof-of-work answer, so bypass tools can't skip ahead. Three bypass attempts lock that network and device out.",
  },
  {
    title: "One device per key",
    body: "A key locks to the first device and Roblox account that runs it. Switched PCs? Move it yourself from the claim page, once every 12 hours.",
  },
  {
    title: "Key check in the loader",
    body: "The loader asks for your key inside Roblox. Replayed requests, made-up Roblox accounts and scraper tools are turned away before any code is sent.",
  },
  {
    title: "Encrypted for your session",
    body: "Once the key checks out, the script is encrypted for that one session. A response captured from someone else's game is useless without their key.",
  },
  {
    title: "Randomized virtual machine",
    body: "Every script is compiled to Luau bytecode and run by a randomized virtual machine. Dumping it shows the machine, not the code.",
  },
] as const;

const SIZE = 340;
const C = SIZE / 2;
const RADII = [160, 130, 100, 70, 42]; // outer to inner, matches LAYERS order
const DASHES = ["3 7", "18 6", "2 4", "28 5", "6 3"];

export default function ContainmentRings() {
  const [active, setActive] = useState(0);

  return (
    <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:gap-16">
      <div className="mx-auto w-full max-w-[340px]">
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="h-auto w-full" aria-hidden>
          <defs>
            <radialGradient id="ring-core" cx="50%" cy="50%" r="50%">
              <stop offset="0%" style={{ stopColor: "rgb(var(--core))", stopOpacity: 0.95 }} />
              <stop offset="55%" style={{ stopColor: "rgb(var(--accent))", stopOpacity: 0.55 }} />
              <stop offset="100%" style={{ stopColor: "rgb(var(--accent))", stopOpacity: 0 }} />
            </radialGradient>
            <filter id="ring-glow" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="4" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {RADII.map((r, i) => {
            const on = i === active;
            return (
              <g key={r}>
                <circle cx={C} cy={C} r={r} style={{ fill: on ? "rgb(var(--accent) / 0.06)" : "transparent" }} className="transition-[fill] duration-300" />
                <circle
                  cx={C}
                  cy={C}
                  r={r}
                  fill="none"
                  style={{ stroke: on ? "rgb(var(--core))" : "rgb(var(--accent) / 0.28)" }}
                  strokeWidth={on ? 2.5 : 1.25}
                  strokeDasharray={DASHES[i]}
                  filter={on ? "url(#ring-glow)" : undefined}
                  className="transition-[stroke,stroke-width] duration-300"
                />
              </g>
            );
          })}

          <circle cx={C} cy={C} r={26} fill="url(#ring-core)" />
          <text x={C} y={C + 4} textAnchor="middle" className="fill-pool font-sans text-[10px] font-bold">
            script
          </text>
        </svg>
      </div>

      <ol className="space-y-1" aria-label="Protection layers, outside in">
        {LAYERS.map((l, i) => {
          const on = i === active;
          return (
            <li key={l.title}>
              <button
                type="button"
                aria-expanded={on}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onClick={() => setActive(i)}
                className={cn(
                  "w-full rounded-lg border px-4 py-3 text-left transition-colors duration-200",
                  on ? "border-accent/35 bg-accent/[0.07]" : "border-transparent hover:bg-shield/60",
                  focusRing,
                )}
              >
                <span className={cn("block text-title font-semibold", on ? "text-fg" : "text-fg-muted")}>{l.title}</span>
                <span
                  className={cn(
                    "grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none",
                    on ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
                  )}
                >
                  <span className="overflow-hidden">
                    <span className="block pt-1.5 text-body-sm text-lead">{l.body}</span>
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
