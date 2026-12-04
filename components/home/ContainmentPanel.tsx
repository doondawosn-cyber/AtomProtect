"use client";

// The homepage hero: a real Lua script being sealed. A scan line sweeps down the panel and each line
// it passes turns into AtomProtect VM output. PROTECTED is the start of the actual output of
// lib/obfuscator ("balanced" preset) for SOURCE, not invented text.

import React, { useCallback, useEffect, useRef, useState } from "react";
import { cn, focusRing } from "@/lib/utils";

const SOURCE = [
  'local Players = game:GetService("Players")',
  'local RunService = game:GetService("RunService")',
  "local me = Players.LocalPlayer",
  "",
  "local function highlight(player)",
  "  if player == me or not player.Character then return end",
  '  local box = Instance.new("Highlight")',
  "  box.FillColor = Color3.fromRGB(94, 155, 255)",
  "  box.Parent = player.Character",
  "end",
  "",
  "for _, p in ipairs(Players:GetPlayers()) do",
  "  highlight(p)",
  "end",
  "Players.PlayerAdded:Connect(function(p)",
  "  p.CharacterAdded:Connect(function() highlight(p) end)",
  "end)",
];

const PROTECTED = [
  "J5=function(r,O,k,J,y)if not k[0X5D49]then y=10881980;k[(0",
  "FW=function(r,O)local k,J,y=15;repeat local J=0X382__7;if",
  "pM=function(r,O,k,J)if not(k)then else local k=(0B1011);wh",
  "S5=((bit32 and bit32.bxor) or (bit and bit.bxor)),",
  "oxD=function(r,O,k,J,y)local P;if O and O>(0B1110000_) the",
  "MFv=function(a,b,c)local d=(7297217);local e=d;for f=1,0B1",
  "uf=function(a,b)local c={};for d=1,0xE do c[d]=(b and b+d)",
  "GE=function(r,O,k)local _st=0XAD0B4;local _x={[_st]=true};",
  'ip9=function(a,b,c,d)if type(a)~="number" then return 0 en',
  "zS=function(a)if not a then return end;local b=type(a);if",
  "iiV=setmetatable({},{__call=function(t,...)return select(1",
  "vm=function(...)local a={...};local b=#a;if b==0 then retu",
  "xn=function(...)",
  "local _select=select;",
  "local _unpack=table.unpack or unpack;",
  "local _pack=function(...) return _select('#',...),{...};en",
  "local _tonumber=tonumber;",
];

const LINES = SOURCE.length;
const GLYPHS = "0123456789abcdefxXB_()[]{};=~#.,+*<>";
const SWEEP_MS = 1900;
const HOLD_MS = 1400;

/** Renders line `i` at sweep position `pos` (0..LINES+1, in lines). */
function frameLine(i: number, pos: number): { text: string; sealed: number } {
  const src = SOURCE[i];
  const out = PROTECTED[i];
  const reveal = Math.max(0, Math.min(1, pos - i)); // 0 = untouched, 1 = fully sealed
  if (reveal <= 0) return { text: src, sealed: 0 };
  if (reveal >= 1) return { text: out, sealed: 1 };
  const len = Math.max(src.length, out.length);
  let s = "";
  for (let j = 0; j < len; j++) {
    const f = j / len;
    if (f < reveal - 0.15) s += out[j] ?? "";
    else if (f < reveal + 0.2) s += GLYPHS[(Math.random() * GLYPHS.length) | 0];
    else s += src[j] ?? "";
  }
  return { text: s.replace(/\s+$/, ""), sealed: reveal };
}

export default function ContainmentPanel() {
  const [view, setView] = useState<"source" | "protected">("source");
  const [pos, setPos] = useState(0); // sweep position in lines
  const [sweeping, setSweeping] = useState(false);
  const raf = useRef<number | null>(null);
  const posRef = useRef(0);
  posRef.current = pos;

  const reducedMotion = () =>
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const sweepTo = useCallback((target: "source" | "protected") => {
    setView(target);
    const end = target === "protected" ? LINES + 1 : 0;
    if (raf.current) cancelAnimationFrame(raf.current);
    if (reducedMotion()) {
      setPos(end);
      setSweeping(false);
      return;
    }
    const from = posRef.current;
    const t0 = performance.now();
    const dur = (SWEEP_MS * Math.abs(end - from)) / (LINES + 1);
    setSweeping(true);
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / Math.max(1, dur));
      const eased = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      setPos(from + (end - from) * eased);
      if (k < 1) raf.current = requestAnimationFrame(tick);
      else setSweeping(false);
    };
    raf.current = requestAnimationFrame(tick);
  }, []);

  // One orchestrated moment on load: show the source, then seal it.
  useEffect(() => {
    const id = window.setTimeout(() => sweepTo("protected"), reducedMotion() ? 0 : HOLD_MS);
    return () => {
      window.clearTimeout(id);
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, [sweepTo]);

  const scanTop = `${(Math.min(pos, LINES) / LINES) * 100}%`;

  return (
    <figure className="relative overflow-hidden rounded-xl border border-accent/25 bg-shield/80 shadow-[0_40px_120px_-40px_rgb(var(--accent)/0.55)] backdrop-blur">
      <figcaption className="flex items-center justify-between gap-3 border-b border-accent/15 px-4 py-2.5">
        <span className="font-data text-caption text-lead">esp.lua</span>
        <div role="group" aria-label="Show code" className="flex rounded-md bg-pool/80 p-0.5 ring-1 ring-inset ring-accent/20">
          {(["source", "protected"] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => sweepTo(v)}
              className={cn(
                "rounded px-2.5 py-1 text-caption font-medium transition-colors duration-150",
                view === v ? "bg-accent text-accent-fg" : "text-lead hover:text-fg",
                focusRing,
              )}
            >
              {v === "source" ? "What you write" : "What players get"}
            </button>
          ))}
        </div>
      </figcaption>

      <div className="relative px-4 py-3">
        <pre
          className="overflow-hidden font-data text-[11.5px] leading-[19px] sm:text-[12.5px] sm:leading-[20px]"
          aria-label={view === "source" ? "Original Lua source" : "The same script after AtomProtect"}
        >
          {SOURCE.map((_, i) => {
            const { text, sealed } = frameLine(i, pos);
            return (
              <div key={i} className="flex whitespace-pre">
                <span aria-hidden className="mr-4 w-5 shrink-0 select-none text-right text-lead/40">
                  {i + 1}
                </span>
                <span
                  className={cn(
                    "min-w-0 overflow-hidden text-ellipsis whitespace-pre transition-colors duration-300",
                    sealed >= 1 ? "text-accent" : sealed > 0 ? "text-core" : "text-fg/85",
                  )}
                >
                  {text || " "}
                </span>
              </div>
            );
          })}
        </pre>

        {sweeping && (
          <div aria-hidden className="scanline pointer-events-none absolute inset-x-0 h-6 -translate-y-1/2" style={{ top: scanTop }} />
        )}
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-accent/15 px-4 py-2.5 text-caption text-lead">
        <span>{view === "protected" ? "17 lines in, 40,665 characters of virtual machine out." : "Readable Lua, exactly as written."}</span>
        <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", view === "protected" ? "bg-accent shadow-[0_0_10px_2px_rgb(var(--accent)/0.7)]" : "bg-lead/50")} />
      </div>
    </figure>
  );
}
