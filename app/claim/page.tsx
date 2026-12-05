// app/claim/page.tsx
"use client";

import React, { useState, useEffect, useRef } from "react";
import Navbar from "@/components/Navbar";
import {
  Key,
  ShieldAlert,
  CheckCircle2,
  Copy,
  Check,
  ArrowRight,
  ShieldCheck,
  RefreshCw,
  ExternalLink,
  Shield,
  Flame,
  Zap,
  Star,
  Skull,
  Clock,
  Lock,
  ChevronRight,
  AlertCircle,
} from "lucide-react";
import type { CheckpointItem, CreatorProfile } from "@/lib/store";
import { SOCIAL_PLATFORMS } from "@/lib/social-platforms";
import { WorkinkLogo } from "@/components/WorkinkLogo";
import { Alert, Badge, Button, Card, Field, Input, buttonClasses } from "@/components/ui";
import { cn, focusRing } from "@/lib/utils";

// Fast client-side Proof-of-Work solver (takes ~20ms in genuine browsers, defeats headless HTTP scrapers)
// It used to stop after 300,000 tries and submit a wrong answer, which the server counts as a
// bypass strike. At the default difficulty (4 hex zeros, ~65k tries on average) that happened to
// about 1 in 100 genuine steps. It now runs until it finds the answer.
async function solvePoW(nonce: string, difficulty: number): Promise<string> {
  const prefix = "0".repeat(difficulty);
  const encoder = new TextEncoder();
  for (let i = 0; i < 200_000_000; i++) {
    const hashBuf = await window.crypto.subtle.digest("SHA-256", encoder.encode(nonce + i));
    const bytes = new Uint8Array(hashBuf);
    let hex = "";
    for (let b = 0; b < Math.ceil(difficulty / 2); b++) hex += bytes[b].toString(16).padStart(2, "0");
    if (hex.startsWith(prefix)) return String(i);
  }
  return "";
}

// The challenge a step must answer lives inside its server-signed active step token. Reading it
// from there (instead of from separately stored page state) means a reload or a late response
// can never make the page answer a stale challenge, which the server would count as a strike.
function powFromStepToken(token: string): { nonce: string; difficulty: number } | null {
  try {
    const b64 = token.split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(atob(b64 + "===".slice((b64.length + 3) % 4)));
    if (typeof json.powNonce === "string" && json.powNonce) {
      return { nonce: json.powNonce, difficulty: Number(json.powDifficulty) || 4 };
    }
  } catch {
    // fall through
  }
  return null;
}

// Anti-tamper check to detect typical browser bypass scripts / userscripts
function checkClientIntegrity(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const fetchStr = Function.prototype.toString.call(window.fetch);
    // If fetch has been replaced by an extension wrapper with typical bypass keywords
    if (
      fetchStr.includes("bypass") ||
      fetchStr.includes("linkvertise") ||
      fetchStr.includes("tampermonkey")
    ) {
      return false;
    }
  } catch {
    // ignore
  }
  return true;
}

// Interactive Slide to Claim Component (blocks bot .click() automation)
function SlideToClaim({
  onComplete,
  disabled,
  loading,
}: {
  onComplete: () => void;
  disabled: boolean;
  loading: boolean;
}) {
  const [sliderPos, setSliderPos] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [completed, setCompleted] = useState(false);
  const trackRef = useRef<HTMLDivElement>(null);
  const dragStartTimeRef = useRef(0);

  const handleStart = (clientX: number) => {
    if (disabled || loading || completed) return;
    setIsDragging(true);
    dragStartTimeRef.current = Date.now();
  };

  const handleMove = (clientX: number) => {
    if (!isDragging || !trackRef.current || completed) return;
    const rect = trackRef.current.getBoundingClientRect();
    const max = rect.width - 44;
    const current = Math.max(0, Math.min(max, clientX - rect.left - 20));
    setSliderPos(current);

    if (current >= max * 0.92) {
      // Must take at least 150ms of human drag movement (anti-bot instant drag spoof)
      if (Date.now() - dragStartTimeRef.current >= 140) {
        setCompleted(true);
        setIsDragging(false);
        setSliderPos(max);
        onComplete();
      }
    }
  };

  // Keyboard: each Right-arrow / End press moves the handle a quarter of the way, so finishing
  // still takes several deliberate presses (like dragging it). Left / Home moves it back.
  const handleKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled || loading || completed || !trackRef.current) return;
    const max = trackRef.current.getBoundingClientRect().width - 44;
    const step = max / 4;
    let next = sliderPos;
    if (e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "End") next = Math.min(max, sliderPos + step);
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown" || e.key === "Home") next = 0;
    else return;
    e.preventDefault();
    if (sliderPos === 0 && next > 0) dragStartTimeRef.current = Date.now();
    setSliderPos(next);
    if (next >= max * 0.92 && Date.now() - dragStartTimeRef.current >= 140) {
      setCompleted(true);
      setSliderPos(max);
      onComplete();
    }
  };

  const handleEnd = () => {
    if (!isDragging) return;
    setIsDragging(false);
    if (!completed) {
      setSliderPos(0);
    }
  };

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => handleMove(e.clientX);
    const onMouseUp = () => handleEnd();
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches[0]) handleMove(e.touches[0].clientX);
    };
    const onTouchEnd = () => handleEnd();

    if (isDragging) {
      window.addEventListener("mousemove", onMouseMove);
      window.addEventListener("mouseup", onMouseUp);
      window.addEventListener("touchmove", onTouchMove);
      window.addEventListener("touchend", onTouchEnd);
    }
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
    };
  }, [isDragging]);

  return (
    <div
      ref={trackRef}
      className={cn(
        "relative flex h-12 w-full select-none items-center overflow-hidden rounded-lg border transition-colors",
        disabled
          ? "cursor-not-allowed border-line bg-surface opacity-50"
          : completed
          ? "border-success/40 bg-success/[0.08]"
          : "border-line-strong bg-surface",
      )}
    >
      {/* Background progress fill */}
      <div
        className={cn(
          "pointer-events-none absolute bottom-0 left-0 top-0 transition-all",
          completed ? "bg-success/15" : "bg-accent/15",
        )}
        style={{ width: `${sliderPos + 44}px` }}
      />

      {/* Guide Text */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center pl-10 text-body-sm font-medium text-fg-muted">
        {loading ? (
          <span className="flex items-center gap-1.5 text-fg">
            <RefreshCw className="size-3.5 animate-spin motion-reduce:animate-none" /> Allocating license key...
          </span>
        ) : completed ? (
          <span className="flex items-center gap-1.5 text-success-text">
            <CheckCircle2 className="size-4" /> Verified, generating key...
          </span>
        ) : (
          <span className="flex items-center gap-1.5">
            <span>Slide to claim your key</span>
            <ArrowRight className="size-3.5 text-fg-subtle" />
          </span>
        )}
      </div>

      {/* Draggable Thumb */}
      <div
        onMouseDown={(e) => handleStart(e.clientX)}
        onTouchStart={(e) => e.touches[0] && handleStart(e.touches[0].clientX)}
        onKeyDown={handleKey}
        style={{ transform: `translateX(${sliderPos}px)` }}
        role="slider"
        tabIndex={disabled || completed ? -1 : 0}
        aria-label="Slide to claim your key. Press the right arrow key to slide."
        aria-disabled={disabled || loading || undefined}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={
          completed ? 100 : trackRef.current ? Math.round((sliderPos / Math.max(1, trackRef.current.getBoundingClientRect().width - 44)) * 100) : 0
        }
        className={cn(
          "absolute left-1 flex h-10 w-10 cursor-grab items-center justify-center rounded-md shadow-popover transition-transform duration-75 active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas",
          completed
            ? "cursor-default bg-success text-canvas"
            : disabled
            ? "bg-surface-active text-fg-disabled"
            : "bg-accent text-accent-fg hover:bg-accent-hover",
        )}
      >
        {completed ? <Check className="size-5" /> : <Key className="size-4" />}
      </div>
    </div>
  );
}

export default function ClaimKeyPage() {
  const [step, setStep] = useState<"verification" | "claimed">("verification");
  const [vpnDetected, setVpnDetected] = useState(false);
  const [loading, setLoading] = useState(false);

  // Dynamic IP Reset State
  const [ipResetting, setIpResetting] = useState(false);
  const [ipResetStatus, setIpResetStatus] = useState<{ message: string; type: "success" | "error" } | null>(null);

  // Script and HWID parameters from URL
  const [scriptSlug, setScriptSlug] = useState("");
  const [claimId, setClaimId] = useState("");
  const [targetScript, setTargetScript] = useState<{ id: string; name: string; slug: string } | null>(null);
  const [availableScripts, setAvailableScripts] = useState<Array<{ id: string; name: string; slug: string }>>([]);

  // Checkpoints & Profile State
  const [checkpoints, setCheckpoints] = useState<CheckpointItem[]>([]);
  const [activeCpIndex, setActiveCpIndex] = useState(0);
  const [completedCpIds, setCompletedCpIds] = useState<string[]>([]);
  const [currentTimer, setCurrentTimer] = useState<number | null>(null);
  const [stepEndTime, setStepEndTime] = useState<number | null>(null);
  const [timerRunning, setTimerRunning] = useState(false);

  // Anti-Bypass Security Session State
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [currentStepToken, setCurrentStepToken] = useState<string | null>(null);
  const [powChallenge, setPowChallenge] = useState<{ nonce: string; difficulty: number } | null>(null);
  const [stepGatewayUrls, setStepGatewayUrls] = useState<string[]>([]);
  const [stepGatewayTokens, setStepGatewayTokens] = useState<string[]>([]);
  const [claimToken, setClaimToken] = useState<string | null>(null);
  const [verifyingStep, setVerifyingStep] = useState(false);
  const [workinkVerifying, setWorkinkVerifying] = useState(false);
  const [workinkOpenedCpId, setWorkinkOpenedCpId] = useState<string | null>(null);
  const [workinkSuccessMessage, setWorkinkSuccessMessage] = useState<string | null>(null);

  // Refs for timer and background tab callbacks
  const currentStepTokenRef = useRef<string | null>(null);
  // One verify request at a time: the timer's auto-verify and a manual "Verify task" click used to
  // overlap, and both could be counted, showing e.g. "4 of 3 completed".
  const verifyInFlightRef = useRef(false);
  currentStepTokenRef.current = currentStepToken;
  const activeCpIndexRef = useRef(0);
  activeCpIndexRef.current = activeCpIndex;
  const checkpointsRef = useRef<CheckpointItem[]>([]);
  checkpointsRef.current = checkpoints;
  const powChallengeRef = useRef<{ nonce: string; difficulty: number } | null>(null);
  powChallengeRef.current = powChallenge;
  const targetScriptRef = useRef<{ id: string; name: string; slug: string } | null>(null);
  targetScriptRef.current = targetScript;
  const claimIdRef = useRef("");
  claimIdRef.current = claimId;
  const claimTokenRef = useRef<string | null>(null);
  claimTokenRef.current = claimToken;

  // Creator Profile
  const [profile, setProfile] = useState<CreatorProfile>({
    display_name: "Revile",
    bio: "Lead Developer & Script Engineer. High performance Lua scripts with advanced protection.",
    avatar_url: "https://api.dicebear.com/7.x/bottts/svg?seed=Revile21",
    emblems: [
      { id: "1", label: "Verified Developer", icon: "verified", color: "#3b82f6" },
      { id: "2", label: "Founder", icon: "crown", color: "#eab308" },
      { id: "3", label: "Tamper Proof", icon: "shield", color: "#10b981" },
    ],
    socials: {
      discord: "https://discord.gg/Ecdp5sBhcz",
      youtube: "https://youtube.com/@revile",
      twitter: "https://x.com/revile",
      github: "https://github.com/",
    },
  });

  // Claim Result State
  const [claimedKey, setClaimedKey] = useState<string | null>(null);
  const [boundIp, setBoundIp] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [alreadyClaimed, setAlreadyClaimed] = useState(false);
  const [claimedMessage, setClaimedMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLockedOut, setIsLockedOut] = useState(false);

  const [claimMethod, setClaimMethod] = useState<"checkpoints" | "discord_oauth">("checkpoints");
  const [discordInvite, setDiscordInvite] = useState("https://discord.gg/Ecdp5sBhcz");
  // "Login with Discord" claim mode: who is signed in, and are they a verified member?
  const [discordMe, setDiscordMe] = useState<{
    available: boolean;
    signed_in: boolean;
    tag?: string;
    status?: "verified" | "not_member" | "not_verified" | "error";
    first_key_free?: boolean; // never claimed a key before -> this one comes right after verifying
    verify_url?: string | null; // direct link to the server's #verify channel
    reauth?: boolean; // the saved Discord sign-in stopped working; sign in again
  } | null>(null);
  const [discordChecking, setDiscordChecking] = useState(false);
  // Messages about the Discord sign-in itself (back from Discord's screen, sign-in expired). Kept
  // apart from `error` so a fresh answer from Discord can clear them: a one-off "couldn't reach
  // Discord" used to stay on screen even after the next check said they were verified.
  const [discordNotice, setDiscordNotice] = useState<string | null>(null);

  const refreshDiscordMe = async () => {
    setDiscordChecking(true);
    try {
      const r = await fetch("/api/claim/discord/me", { cache: "no-store" });
      const me = await r.json();
      if (me?.reauth) setDiscordNotice("Your Discord sign-in expired. Press Verify with Discord again.");
      else if (me?.signed_in && me.status && me.status !== "error") setDiscordNotice(null);
      // A failed check (network blip, Discord busy) keeps the last answer instead of signing the
      // player out on screen.
      setDiscordMe((prev) => (me && typeof me.available === "boolean" ? me : prev));
    } catch {
      // keep the previous state; the next poll retries
    } finally {
      setDiscordChecking(false);
    }
  };

  const signOutDiscord = async () => {
    try {
      await fetch("/api/claim/discord/me", { method: "DELETE" });
    } catch {}
    setDiscordMe((m) => (m ? { available: m.available, signed_in: false } : m));
  };

  const discordStartUrl = () => {
    const q = new URLSearchParams();
    if (scriptSlug) q.set("script", scriptSlug);
    if (claimId) q.set("hwid", claimId);
    return `/api/claim/discord/start?${q.toString()}`;
  };

  const handleResetIp = async () => {
    if (!claimedKey) return;
    setIpResetting(true);
    setIpResetStatus(null);
    try {
      const res = await fetch("/api/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset_hwid", key: claimedKey }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to reset device");
      setIpResetStatus({ message: data.message || "Device lock cleared!", type: "success" });
    } catch (err: unknown) {
      setIpResetStatus({
        message: err instanceof Error ? err.message : "Failed to reset device",
        type: "error",
      });
    } finally {
      setIpResetting(false);
    }
  };

  const checkAlreadyClaimed = async (slugToCheck: string) => {
    try {
      const url = slugToCheck
        ? `/api/claim?script_slug=${encodeURIComponent(slugToCheck)}`
        : "/api/claim";
      const res = await fetch(url);
      const data = await res.json();
      if (data.already_claimed && data.key) {
        setClaimedKey(data.key);
        setBoundIp(data.bound_ip);
        setExpiresAt(data.expires_at);
        setAlreadyClaimed(true);
        setClaimedMessage(data.message || null);
        setStep("claimed");
        if (data.discord_invite_url) {
          setDiscordInvite(data.discord_invite_url);
        }
      }
    } catch {
      // ignore
    }
  };

  // Initialize anti-bypass checkpoint session with server clock
  const initCheckpointSession = async (slug: string, hwidParam?: string) => {
    try {
      const activeHwid = hwidParam || claimId;
      // Resume the saved checkpoint session (coming back from Work.ink / reloading) so steps already
      // finished still count. The server only resumes it if it's real, recent and for this script.
      let resumeSessionId: string | undefined;
      let hasStoredClaimToken = false;
      try {
        const raw = localStorage.getItem(`atom_cp_progress_${slug || "default"}`) || sessionStorage.getItem(`atom_cp_progress_${slug || "default"}`);
        if (raw) {
          const p = JSON.parse(raw);
          resumeSessionId = p.sessionId || undefined;
          hasStoredClaimToken = Boolean(p.claimToken);
        }
      } catch {}
      const res = await fetch("/api/checkpoints/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start",
          script_slug: slug,
          hwid: activeHwid,
          resume_session_id: resumeSessionId,
        }),
      });
      const data = await res.json();
      if (data.locked_out) {
        setIsLockedOut(true);
        setError(data.error || "Access Denied: Your IP or device (HWID) is locked out from claiming keys.");
        return;
      }
      if (data.success) {
        setSessionId(data.sessionId || data.sessionToken);
        setPowChallenge(data.powChallenge);
        if (data.stepDetails && Array.isArray(data.stepDetails) && data.stepDetails.length > 0) {
          setCheckpoints(
            data.stepDetails.map((s: any) => ({
              id: s.id,
              script_id: "all",
              title: s.title,
              url: s.url || s.gatewayUrl,
              duration_seconds: s.duration_seconds,
              order: s.order,
              created_at: new Date().toISOString(),
              gatewayToken: s.gatewayToken,
              gatewayUrl: s.gatewayUrl,
              is_workink: s.is_workink,
            }))
          );
          setStepGatewayUrls(data.stepDetails.map((s: any) => s.gatewayUrl));
          setStepGatewayTokens(data.stepDetails.map((s: any) => s.gatewayToken));

          // Server truth for which steps this session has finished (survives lost browser storage).
          const doneSteps: number[] = Array.isArray(data.completed_steps) ? data.completed_steps : [];
          const doneIds = data.stepDetails
            .filter((_: any, i: number) => doneSteps.includes(i))
            .map((s: any) => s.id);
          if (data.resumed) {
            setCompletedCpIds((prev) => Array.from(new Set([...prev.filter((id) => doneIds.includes(id)), ...doneIds])));
            let next = 0;
            while (doneSteps.includes(next)) next++;
            setActiveCpIndex(next);
          } else if (resumeSessionId && !hasStoredClaimToken) {
            // The saved session couldn't be resumed (expired / other script): its progress no longer counts.
            setCompletedCpIds([]);
            setActiveCpIndex(0);
          }
        }
      }
    } catch (err) {
      console.error("Failed to init checkpoint session:", err);
    }
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    let slug = params.get("script") || "";
    // Coming back from Work.ink: the script whose checkpoint the player actually opened wins over
    // whatever the Work.ink link's destination URL says. A destination copied for another script
    // (or with no ?script= at all) used to land the player on the wrong script, or on the picker,
    // where the single-use token was wasted.
    const returningToken = params.get("t") || params.get("token") || params.get("workink_token");
    if (returningToken) {
      try {
        const pending = JSON.parse(localStorage.getItem("atom_wk_pending") || "null");
        if (pending && typeof pending.slug === "string" && pending.slug && Date.now() - Number(pending.at || 0) < 2 * 60 * 60 * 1000) {
          slug = pending.slug;
        }
      } catch {}
    }
    if (slug) {
      try { sessionStorage.setItem("atom_last_script", slug); } catch {}
    } else {
      try { slug = sessionStorage.getItem("atom_last_script") || ""; } catch {}
    }

    let cid = params.get("hwid") || params.get("claim_id") || params.get("id") || "";
    if (cid) {
      try { sessionStorage.setItem("atom_last_hwid", cid); } catch {}
    } else {
      try { cid = sessionStorage.getItem("atom_last_hwid") || ""; } catch {}
    }

    setScriptSlug(slug);
    setClaimId(cid);

    // Back from the Discord OAuth screen: explain any problem, then drop the param.
    const dc = params.get("discord");
    if (dc) {
      const msgs: Record<string, string> = {
        not_member: "You're signed in, but you haven't joined our Discord server yet. Join it and press Verify in #verify. This page updates by itself.",
        not_verified: "You're in the server but not verified yet. Press Verify in the #verify channel. This page updates by itself.",
        cancelled: "Discord sign-in was cancelled.",
        expired: "That Discord sign-in link expired. Please try again.",
        failed: "Discord sign-in failed. Please try again.",
        unavailable: "Discord sign-in isn't set up yet. Please contact the administrator.",
      };
      // "verified" and "checking" (Discord didn't answer yet; the page keeps checking) need no message.
      if (msgs[dc]) setDiscordNotice(msgs[dc]);
      const clean = new URL(window.location.href);
      clean.searchParams.delete("discord");
      window.history.replaceState({}, document.title, clean.toString());
    }
    refreshDiscordMe();

    checkAlreadyClaimed(slug);

    // Fetch site settings
    fetch("/api/settings")
      .then((r) => r.json())
      .then((s) => {
        const actual = s?.settings || s;
        if (actual?.claim_method) setClaimMethod(actual.claim_method);
        if (actual?.discord_invite_url) setDiscordInvite(actual.discord_invite_url);
      })
      .catch(() => {});

    // Fetch list of active scripts
    fetch("/api/scripts")
      .then((r) => r.json())
      .then((data) => {
        const scriptList = Array.isArray(data) ? data : (data.scripts || []);
        const activeOnly = scriptList
          .filter((sc: { is_active?: boolean }) => sc.is_active !== false)
          .map((sc: { id: string; name: string; slug: string }) => ({
            id: sc.id,
            name: sc.name,
            slug: sc.slug,
          }));
        setAvailableScripts(activeOnly);

        let target: { id: string; name: string; slug: string } | null = null;
        if (slug) {
          target =
            activeOnly.find(
              (sc: { id: string; name: string; slug: string }) =>
                sc.slug.toLowerCase() === slug.toLowerCase() ||
                sc.id === slug ||
                sc.name.toLowerCase() === slug.toLowerCase()
            ) || null;
        }
        // No script in the link: don't guess one (that silently handed out keys for a script the
        // player didn't pick). The "Select a script" picker shows instead.
        if (target) setTargetScript(target);
      })
      .catch(() => {});

    // Fetch checkpoints & profile
    const cpEndpoint = slug
      ? `/api/checkpoints?script_slug=${encodeURIComponent(slug)}`
      : "/api/checkpoints";

    fetch(cpEndpoint)
      .then((res) => {
        if (res.status === 403) {
          setVpnDetected(true);
          throw new Error("VPN_DETECTED");
        }
        return res.json();
      })
      .then((data) => {
        if (data.profile) setProfile(data.profile);
        if (data.checkpoints && Array.isArray(data.checkpoints) && data.checkpoints.length > 0) {
          setCheckpoints(data.checkpoints);
        }
        if (data.script && slug) setTargetScript(data.script);
      })
      .catch(() => {});

    // Initialize anti-bypass session if slug present
    if (slug) {
      initCheckpointSession(slug, cid);
    }
  }, []);

  // Save checkpoint progress to localStorage & sessionStorage (3-minute retention)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const key = `atom_cp_progress_${scriptSlug || "default"}`;
    if (completedCpIds.length > 0 || claimToken || sessionId || workinkOpenedCpId || currentStepToken) {
      try {
        const payload = JSON.stringify({
          completedCpIds,
          activeCpIndex,
          claimToken,
          sessionId,
          stepEndTime,
          currentStepToken,
          workinkOpenedCpId,
          powChallenge,
          savedAt: Date.now(),
        });
        localStorage.setItem(key, payload);
        sessionStorage.setItem(key, payload);
      } catch {}
    }
  }, [completedCpIds, activeCpIndex, claimToken, sessionId, stepEndTime, currentStepToken, workinkOpenedCpId, powChallenge, scriptSlug]);

  // Restore checkpoint progress from localStorage / sessionStorage on load/reload (60-minute validity,
  // matching how long checkpoint links stay valid; 3 minutes was shorter than a typical Work.ink task)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const key = `atom_cp_progress_${scriptSlug || "default"}`;
    try {
      const raw = localStorage.getItem(key) || sessionStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        const age = Date.now() - (parsed.savedAt || 0);
        const isValid = age <= 60 * 60 * 1000 || Boolean(parsed.claimToken);

        if (!isValid) {
          localStorage.removeItem(key);
          sessionStorage.removeItem(key);
          return;
        }

        if (Array.isArray(parsed.completedCpIds) && parsed.completedCpIds.length > 0) {
          setCompletedCpIds(parsed.completedCpIds);
        }
        if (typeof parsed.activeCpIndex === "number") {
          setActiveCpIndex(parsed.activeCpIndex);
        }
        if (parsed.claimToken) {
          setClaimToken(parsed.claimToken);
        }
        if (parsed.sessionId) {
          setSessionId(parsed.sessionId);
        }
        if (parsed.workinkOpenedCpId) {
          setWorkinkOpenedCpId(parsed.workinkOpenedCpId);
        }
        if (parsed.powChallenge) {
          setPowChallenge(parsed.powChallenge);
        }
        if (parsed.currentStepToken) {
          setCurrentStepToken(parsed.currentStepToken);
        }
        if (parsed.stepEndTime && parsed.stepEndTime > Date.now()) {
          const rem = Math.ceil((parsed.stepEndTime - Date.now()) / 1000);
          setStepEndTime(parsed.stepEndTime);
          setCurrentTimer(rem);
          setTimerRunning(true);
        } else if (parsed.stepEndTime && parsed.currentStepToken) {
          setCurrentTimer(0);
          setTimerRunning(false);
        }
      }
    } catch {}
  }, [scriptSlug]);

  // Work.ink Token Return Auto-Verification (Strict Server API Check)
  useEffect(() => {
    if (typeof window === "undefined" || checkpoints.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const workinkToken = params.get("t") || params.get("token") || params.get("workink_token");

    if (!workinkToken) return;

    // Wait until the (resumed) checkpoint session is known. Verifying before that used to send no or
    // the wrong session, get rejected, and — because a Work.ink token is single-use — force a redo.
    if (!sessionId) return;

    if ((window as any).__verifyingWorkinkToken === workinkToken) return;
    (window as any).__verifyingWorkinkToken = workinkToken;

    const verifyWorkinkReturn = async () => {
      setWorkinkVerifying(true);
      setError(null);

      const key = `atom_cp_progress_${scriptSlug || "default"}`;
      let currentIndex = activeCpIndex;
      let currentCompleted = [...completedCpIds];
      const storedSessionId = sessionId; // set by the resumed "start" call, so it's the right session

      try {
        const raw = localStorage.getItem(key) || sessionStorage.getItem(key);
        if (raw) {
          const parsed = JSON.parse(raw);
          const age = Date.now() - (parsed.savedAt || 0);
          if (age <= 60 * 60 * 1000 || parsed.claimToken) {
            if (typeof parsed.activeCpIndex === "number") currentIndex = parsed.activeCpIndex;
            if (Array.isArray(parsed.completedCpIds)) currentCompleted = parsed.completedCpIds;
          }
        }
      } catch {}

      // Identify which step is actually being completed (supports multiple sequential Work.ink checkpoints)
      const stepToVerify =
        currentCompleted.length < checkpoints.length
          ? currentCompleted.length
          : Math.min(checkpoints.length - 1, currentIndex);

      const activeCp = checkpoints[stepToVerify] || checkpoints[currentIndex] || checkpoints[0];

      try {
        const res = await fetch("/api/checkpoints/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "verify_workink",
            token: workinkToken,
            sessionId: storedSessionId,
            stepIndex: stepToVerify,
            totalSteps: checkpoints.length,
            script_id: targetScript?.id || scriptSlug,
          }),
        });

        const data = await res.json();
        if (data.success) {
          // Mark exactly the steps the server has recorded for this session.
          const creditedStep = typeof data.stepIndex === "number" ? data.stepIndex : stepToVerify;
          const serverDone: number[] = Array.isArray(data.completed_steps) ? data.completed_steps : [creditedStep];
          const serverDoneIds = checkpoints.filter((_, i) => serverDone.includes(i)).map((c) => c.id);
          const newCompleted = Array.from(new Set([...currentCompleted, ...serverDoneIds, (checkpoints[creditedStep] || activeCp).id]));
          setCompletedCpIds(newCompleted);
          let nextIdx = 0;
          while (serverDone.includes(nextIdx)) nextIdx++;

          if (data.allCompleted && data.claimToken) {
            setClaimToken(data.claimToken);
            setActiveCpIndex(checkpoints.length);
            setWorkinkOpenedCpId(null);
            setWorkinkSuccessMessage("All Work.ink tasks verified. Use the slider below to unlock your key.");
          } else {
            setActiveCpIndex(nextIdx);
            setWorkinkOpenedCpId(null);
            setWorkinkSuccessMessage(`Work.ink step ${creditedStep + 1} completed. Continue to the next task.`);
          }

          // Immediately persist fresh completion progress so tab-close/refresh retains it
          try {
            const updatedState = {
              completedCpIds: newCompleted,
              activeCpIndex: data.allCompleted ? checkpoints.length : nextIdx,
              claimToken: data.claimToken || claimToken,
              sessionId: storedSessionId,
              workinkOpenedCpId: null,
              savedAt: Date.now(),
            };
            localStorage.setItem(key, JSON.stringify(updatedState));
            sessionStorage.setItem(key, JSON.stringify(updatedState));
          } catch {}

          try { localStorage.removeItem("atom_wk_pending"); } catch {}

          // Clean token from URL history cleanly
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete("t");
          cleanUrl.searchParams.delete("token");
          cleanUrl.searchParams.delete("workink_token");
          window.history.replaceState({}, document.title, cleanUrl.toString());
        } else {
          setError(data.error || "Work.ink tasks have not been completed. Please finish the tasks to unlock the slider.");
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Error validating Work.ink completion.";
        setError(msg);
      } finally {
        setWorkinkVerifying(false);
      }
    };

    verifyWorkinkReturn();
  }, [checkpoints, scriptSlug, activeCpIndex, completedCpIds, sessionId, targetScript]);

  // Timer Countdown Handler with wall-clock calculation & visibility/focus listener
  useEffect(() => {
    if (!timerRunning || !stepEndTime) return;

    const updateCountdown = () => {
      const remaining = Math.max(0, Math.ceil((stepEndTime - Date.now()) / 1000));
      setCurrentTimer(remaining);
      if (remaining <= 0) {
        setTimerRunning(false);
        setStepEndTime(null);
        handleVerifyCurrentStep();
      }
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);

    const onVisible = () => {
      if (document.visibilityState === "visible") {
        updateCountdown();
      }
    };

    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [timerRunning, stepEndTime]);

  // Click handler: opens secure gateway link and starts timer
  const handleStartCheckpoint = async (cp: CheckpointItem, index: number) => {
    if (completedCpIds.includes(cp.id)) return;
    if (index !== activeCpIndex) return;

    setError(null);

    // Verify browser integrity
    if (!checkClientIntegrity()) {
      setError("Tampermonkey / Bypasser script detected. Please disable any script extensions and reload.");
      return;
    }

    let gatewayToken = stepGatewayTokens[index] || (cp as any).gatewayToken;
    let gatewayUrl = stepGatewayUrls[index] || cp.url;
    let activeSessionId = sessionId;

    // Fallback: If session not yet initialized or token missing, initialize now
    if (!gatewayToken) {
      try {
        const initRes = await fetch("/api/checkpoints/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "start",
            script_slug: scriptSlug || targetScript?.slug || "",
            hwid: claimId,
            resume_session_id: sessionId || undefined, // keep the same session so finished steps still count
          }),
        });
        const initData = await initRes.json();
        if (initData.success && initData.stepDetails && initData.stepDetails[index]) {
          gatewayToken = initData.stepDetails[index].gatewayToken;
          gatewayUrl = initData.stepDetails[index].gatewayUrl;
          setSessionId(initData.sessionId);
          activeSessionId = initData.sessionId;
          setPowChallenge(initData.powChallenge);
          setStepGatewayUrls(initData.stepDetails.map((s: any) => s.gatewayUrl));
          setStepGatewayTokens(initData.stepDetails.map((s: any) => s.gatewayToken));
        }
      } catch (err) {
        console.error("Init session fallback error:", err);
      }
    }

    const isWorkink = Boolean(
      cp.duration_seconds === 0 ||
      cp.url?.includes("work.ink") ||
      cp.url?.includes("workink.net") ||
      (cp as any).is_workink
    );

    // Save state to localStorage immediately before navigation so tab-close/reload retains it
    const key = `atom_cp_progress_${scriptSlug || "default"}`;
    try {
      const stateToPersist = {
        completedCpIds,
        activeCpIndex: index,
        claimToken,
        sessionId: activeSessionId,
        currentStepToken,
        workinkOpenedCpId: cp.id,
        powChallenge,
        savedAt: Date.now(),
      };
      localStorage.setItem(key, JSON.stringify(stateToPersist));
      sessionStorage.setItem(key, JSON.stringify(stateToPersist));
    } catch {}

    // For Work.ink: navigate in SAME TAB so returning from Work.ink brings them right back into this tab!
    if (isWorkink) {
      // Remember which script this Work.ink task belongs to (see the return handling above).
      try {
        localStorage.setItem(
          "atom_wk_pending",
          JSON.stringify({ slug: scriptSlug || targetScript?.slug || "", cpId: cp.id, at: Date.now() })
        );
      } catch {}
      setWorkinkOpenedCpId(cp.id);
      setTimerRunning(false);
      setCurrentTimer(null);
      setStepEndTime(null);
      if (gatewayUrl) {
        window.location.href = gatewayUrl;
      }
      return;
    }

    // For timed tasks: open destination in a new tab so the dwell timer ticks down on this page
    if (gatewayUrl) {
      window.open(gatewayUrl, "_blank", "noopener,noreferrer");
    }

    if (!gatewayToken) {
      setError("Unable to initialize secure task gateway. Please refresh and try again.");
      return;
    }

    // Call server to stamp start time on the server clock and get active step token
    try {
      const res = await fetch("/api/checkpoints/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "start_step",
          gatewayToken,
        }),
      });

      const data = await res.json();
      if (data.success && data.activeStepToken) {
        setCurrentStepToken(data.activeStepToken);
        if (data.powChallenge) {
          setPowChallenge(data.powChallenge);
        }

        const dur = data.duration || cp.duration_seconds || 5;
        const endTime = Date.now() + dur * 1000;
        setStepEndTime(endTime);
        setCurrentTimer(dur);
        setTimerRunning(true);
      } else {
        setError(data.error || "Failed to start checkpoint step.");
      }
    } catch (e) {
      console.error(e);
      setError("Failed to connect to verification server.");
    }
  };

  // Verify step completion with server
  const handleVerifyCurrentStep = async (tokenOverride?: string, indexOverride?: number) => {
    const activeToken = tokenOverride || currentStepTokenRef.current;
    const activeIndex = indexOverride !== undefined ? indexOverride : activeCpIndexRef.current;
    const activeCp = checkpointsRef.current[activeIndex];
    if (!activeCp || !activeToken) return;
    if (verifyInFlightRef.current) return;
    verifyInFlightRef.current = true;

    setVerifyingStep(true);
    setError(null);

    try {
      // Compute proof of work in background
      let powSolution = "";
      const curPow = powFromStepToken(activeToken) || powChallengeRef.current;
      if (curPow) {
        powSolution = await solvePoW(curPow.nonce, curPow.difficulty);
      }

      const res = await fetch("/api/checkpoints/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verify_step",
          activeStepToken: activeToken,
          powSolution,
          powNonce: curPow?.nonce || "",
          hwid: claimIdRef.current,
          stepIndex: activeIndex,
          script_id: targetScriptRef.current?.id,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        if (data.already_verified) {
          // A duplicate verify of a step that already went through (e.g. the timer and a manual
          // click racing). Progress is already recorded server-side; just reflect it.
          setCompletedCpIds((prev) => (prev.includes(activeCp.id) ? prev : [...prev, activeCp.id]));
          setStepEndTime(null);
          setCurrentStepToken(null);
          if (!claimTokenRef.current) {
            setError("This step was already verified. Reload the page to continue where you left off.");
          }
          return;
        }
        if (data.locked_out) {
          setIsLockedOut(true);
          setError(data.error || "Access Denied: You have been locked out due to multiple bypass attempts.");
          return;
        }
        if (data.remainingSeconds) {
          setError(
            data.error ||
              `Task dwell time not reached. Please wait ${data.remainingSeconds}s on the destination page.`
          );
          const endTime = Date.now() + data.remainingSeconds * 1000;
          setStepEndTime(endTime);
          setCurrentTimer(data.remainingSeconds);
          setTimerRunning(true);
        } else {
          setError(data.error || "Verification failed. Please complete the task genuinely.");
          if (
            data.error?.includes("expired") ||
            data.error?.includes("interrupted") ||
            data.error?.includes("token") ||
            data.error?.includes("session")
          ) {
            setCurrentStepToken(null);
          }
        }
        return;
      }

      // Step successfully verified on server!
      setCompletedCpIds((prev) => (prev.includes(activeCp.id) ? prev : [...prev, activeCp.id]));
      setStepEndTime(null);

      if (data.allCompleted && data.claimToken) {
        setClaimToken(data.claimToken);
      } else if (data.nextStep !== undefined) {
        setActiveCpIndex(data.nextStep);
        setCurrentStepToken(null);
        if (data.nextPowChallenge) {
          setPowChallenge(data.nextPowChallenge);
        }
      }
    } catch (err) {
      console.error(err);
      setError("Failed to verify step with server. Please try again.");
    } finally {
      verifyInFlightRef.current = false;
      setVerifyingStep(false);
    }
  };

  const allCheckpointsDone =
    checkpoints.length > 0 && checkpoints.every((cp) => completedCpIds.includes(cp.id));

  // Discord mode: the first key an account ever claims comes right after verifying; every key
  // after that (any script) needs the regular checkpoint tasks. The server enforces the same rule.
  const discordVerified = Boolean(discordMe?.signed_in && discordMe.status === "verified");
  const discordFreeKey = discordVerified && discordMe?.first_key_free === true;

  // First key: claim it automatically the moment they're verified (one shot).
  const autoClaimedRef = useRef(false);
  const busyRetriesRef = useRef(0);
  useEffect(() => {
    if (claimMethod !== "discord_oauth" || !discordFreeKey) return;
    if (step === "claimed" || loading || autoClaimedRef.current || !scriptSlug) return;
    autoClaimedRef.current = true;
    handleClaimKey();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claimMethod, discordFreeKey, scriptSlug, step, loading]);

  // As soon as we know who they are (and which script), show the key their Discord account
  // already owns for it, instead of letting them do the tasks for a second one.
  useEffect(() => {
    if (claimMethod !== "discord_oauth" || !discordVerified || !scriptSlug || step === "claimed") return;
    checkAlreadyClaimed(scriptSlug);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claimMethod, discordVerified, scriptSlug]);

  // Discord mode: once signed in but not yet a verified member, re-check membership on a timer so
  // joining + verifying in the server is detected automatically. It used to stop for good after
  // ~3.5 minutes, which is shorter than joining + verifying often takes (and phones pause the tab
  // while the player is in the Discord app), so the page sat on "not verified" until reloaded.
  // Now: every 4s for the first 5 minutes, then every 15s, plus an immediate check whenever the
  // player switches back to this tab. Stops as soon as they're verified.
  useEffect(() => {
    if (claimMethod !== "discord_oauth") return;
    if (step === "claimed") return;
    if (!discordMe?.available || !discordMe.signed_in) return;
    if (discordMe.status === "verified") return;
    const startedAt = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const delay = Date.now() - startedAt < 5 * 60 * 1000 ? 4000 : 15000;
      timer = setTimeout(() => {
        if (document.visibilityState === "visible") refreshDiscordMe();
        schedule();
      }, delay);
    };
    schedule();
    const onBack = () => {
      if (document.visibilityState === "visible") refreshDiscordMe();
    };
    document.addEventListener("visibilitychange", onBack);
    window.addEventListener("focus", onBack);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onBack);
      window.removeEventListener("focus", onBack);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claimMethod, discordMe?.available, discordMe?.signed_in, discordMe?.status, step]);

  // Claim key handler (validates claim_token with server)
  const handleClaimKey = async () => {
    if (!scriptSlug && availableScripts.length > 0) {
      setError("Please select which script you want to claim a key for.");
      return;
    }

    if (claimMethod === "discord_oauth" && !discordMe?.signed_in) {
      setError("Please sign in with Discord to claim your license key.");
      return;
    }

    const freeFirstKey = claimMethod === "discord_oauth" && discordMe?.first_key_free === true;
    if (!freeFirstKey && (!sessionId || !claimToken)) {
      setError("Missing checkpoint authorization token. Please complete all tasks.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      // Discord mode: identity comes from the server's signed OAuth cookie, not from this body.
      const res = await fetch("/api/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          script_slug: scriptSlug,
          claim_id: claimId,
          hwid: claimId,
          session_id: sessionId,
          claim_token: claimToken,
        }),
      });

      const data = await res.json();

      if (data.discord_required || data.discord_status || data.checkpoints_required) {
        refreshDiscordMe(); // e.g. free first key already used elsewhere -> switch to the tasks
      }

      // Discord didn't answer the server's membership re-check: try again by itself a few times
      // instead of leaving the player on an error.
      if (data.discord_busy && busyRetriesRef.current < 3) {
        busyRetriesRef.current += 1;
        setError("Discord is a bit slow right now, retrying...");
        setTimeout(() => void handleClaimKey(), 4000 * busyRetriesRef.current);
        return;
      }

      if (data.locked_out) {
        setIsLockedOut(true);
        throw new Error(data.error || "Access Denied: You have been locked out due to multiple bypass attempts.");
      }

      if (res.status === 403 && data.error?.includes("VPN")) {
        setVpnDetected(true);
        throw new Error(data.error);
      }

      if (!res.ok) {
        throw new Error(data.error || "Failed to claim license key");
      }

      setClaimedKey(data.key);
      setBoundIp(data.bound_ip);
      setExpiresAt(data.expires_at);
      setAlreadyClaimed(data.already_claimed || false);
      setClaimedMessage(data.already_claimed ? data.message || null : null);
      setStep("claimed");
      if (claimMethod === "discord_oauth") refreshDiscordMe(); // free first key is now used up
      try {
        sessionStorage.removeItem(`atom_cp_progress_${scriptSlug || "default"}`);
      } catch {}
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Error claiming key";
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const copyKey = () => {
    if (!claimedKey) return;
    navigator.clipboard.writeText(claimedKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const renderEmblemIcon = (iconName: string) => {
    switch (iconName) {
      case "shield":
        return <Shield className="w-3 h-3" />;
      case "flame":
        return <Flame className="w-3 h-3" />;
      case "zap":
        return <Zap className="w-3 h-3" />;
      case "star":
        return <Star className="w-3 h-3" />;
      case "skull":
        return <Skull className="w-3 h-3" />;
      default:
        return <ShieldCheck className="w-3 h-3" />;
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-fg">
      <Navbar />

      <main className="mx-auto flex w-full max-w-6xl flex-1 items-start justify-center p-4 sm:p-6 lg:items-center lg:p-8">
        <div className="grid w-full grid-cols-1 items-start gap-4 lg:grid-cols-12 lg:gap-6">
          {/* LEFT COLUMN: CREATOR PROFILE CARD */}
          <Card className="flex flex-col items-center p-6 text-center lg:col-span-5">
            {/* Avatar */}
            <div className="relative mb-3.5">
              <div className="size-20 rounded-full p-0.5 ring-1 ring-line-strong">
                <img
                  src={profile.avatar_url || "https://api.dicebear.com/7.x/bottts/svg?seed=Revile21"}
                  alt="Creator avatar"
                  className="h-full w-full rounded-full bg-canvas object-cover"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src =
                      "https://api.dicebear.com/7.x/bottts/svg?seed=Revile21";
                  }}
                />
              </div>
              <span
                aria-hidden
                className="absolute bottom-1 right-1 size-3.5 rounded-full border-2 border-surface-raised bg-success"
              />
            </div>

            {/* Display Name */}
            <div className="flex items-center gap-2">
              <h2 className="text-heading font-semibold text-fg">{profile.display_name || "Revile"}</h2>
              <Badge tone="success" dot>
                Official
              </Badge>
            </div>

            {/* Emblems (colors are creator-configured) */}
            {profile.emblems && profile.emblems.length > 0 && (
              <div className="my-3 flex flex-wrap items-center justify-center gap-1.5">
                {profile.emblems.map((emb) => {
                  const color = emb.color || "#5e9bff";
                  return (
                    <Badge
                      key={emb.id}
                      className="bg-surface"
                      style={{ color, ["--tw-ring-color" as string]: `${color}55` } as React.CSSProperties}
                    >
                      {renderEmblemIcon(emb.icon)}
                      <span>{emb.label}</span>
                    </Badge>
                  );
                })}
              </div>
            )}

            {/* Bio */}
            <p className="mb-4 max-w-sm text-body-sm text-fg-muted">
              {profile.bio || "Lead Developer & Script Engineer."}
            </p>

            {/* Social links (third-party brand colors kept on the icons) */}
            <div className="flex w-full flex-wrap items-center justify-center gap-2 border-t border-line pt-4">
              {SOCIAL_PLATFORMS.map((platform) => {
                const isEnabled = profile.social_toggles?.[platform.key] !== false;
                const link = (profile.socials as Record<string, string | undefined>)[platform.key];
                if (!isEnabled || !link) return null;

                return (
                  <a
                    key={platform.key}
                    href={link}
                    target="_blank"
                    rel="noreferrer"
                    className={buttonClasses({ variant: "secondary", size: "sm" })}
                  >
                    <svg className="fill-current" viewBox="0 0 24 24" style={{ color: platform.color }} aria-hidden>
                      <path d={platform.path} />
                    </svg>
                    <span>{platform.name}</span>
                  </a>
                );
              })}
            </div>

            {claimId && (
              <div className="mt-4 w-full truncate border-t border-line pt-3 font-data text-caption text-fg-subtle">
                HWID: {claimId.slice(0, 16)}...
              </div>
            )}
          </Card>

          {/* RIGHT COLUMN: MAIN KEY CLAIM CONTAINER */}
          <Card className="relative p-5 sm:p-6 lg:col-span-7">
            <div className="mb-5 flex items-start justify-between gap-3 border-b border-line pb-4">
              <div className="flex items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-md border border-line bg-surface text-accent-text">
                  <Key className="size-4" />
                </span>
                <div>
                  <h1 className="text-title font-semibold text-fg">License key gateway</h1>
                  <p className="text-body-sm text-fg-muted">
                    {claimMethod === "discord_oauth"
                      ? "Verify with Discord, then complete the checkpoint tasks to get your key."
                      : "Complete the checkpoint tasks below to get your key."}
                  </p>
                </div>
              </div>

              <Badge tone="success" className="hidden sm:inline-flex">
                <ShieldCheck className="size-3" />
                Anti-bypass shield
              </Badge>
            </div>

            {/* Lockout Banner */}
            {isLockedOut && (
              <Alert
                tone="danger"
                icon={<Skull />}
                title="Access permanently locked out"
                className="mb-4"
                action={
                  <>
                    <span className="text-caption text-fg-subtle">Think this is an error? Appeal in Discord.</span>
                    <a
                      href={discordInvite}
                      target="_blank"
                      rel="noreferrer"
                      className={buttonClasses({ variant: "secondary", size: "xs" })}
                    >
                      Join Discord
                    </a>
                  </>
                }
              >
                Your network IP and device HWID have been locked out due to repeated checkpoint bypass violations (3/3
                attempts). You can no longer claim license keys.
              </Alert>
            )}

            {/* VPN Detected Banner */}
            {vpnDetected && (
              <Alert
                tone="danger"
                icon={<ShieldAlert />}
                title="VPN or proxy detected"
                className="mb-4"
                action={
                  <Button variant="secondary" size="sm" onClick={() => window.location.reload()}>
                    <RefreshCw />
                    <span>Reload page</span>
                  </Button>
                }
              >
                To prevent abuse, keys can&apos;t be claimed through a VPN or proxy network. Turn off your VPN, then
                reload this page.
              </Alert>
            )}

            {/* Error Banner */}
            {error && !vpnDetected && (
              <Alert tone="danger" icon={<AlertCircle />} className="mb-4">
                {error}
              </Alert>
            )}
            {discordNotice && !error && !vpnDetected && step !== "claimed" && claimMethod === "discord_oauth" && (
              <Alert tone="warning" icon={<AlertCircle />} className="mb-4">
                {discordNotice}
              </Alert>
            )}

            {/* STAGE 1: CHECKPOINTS */}
            {step === "verification" && !vpnDetected && (
              <div className="space-y-5">
                {!scriptSlug && availableScripts.length > 0 ? (
                  <Card variant="inset" className="space-y-3 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-body-sm font-semibold text-fg">
                        <Lock className="size-4 text-fg-subtle" />
                        Select a script
                      </span>
                      <Badge tone="warning">Required</Badge>
                    </div>
                    <p className="text-body-sm text-fg-muted">Each key works for one script only.</p>
                    <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                      {availableScripts.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            setScriptSlug(s.slug);
                            setTargetScript(s);
                            setError(null);
                            checkAlreadyClaimed(s.slug);
                            initCheckpointSession(s.slug);
                            fetch(`/api/checkpoints?script_slug=${encodeURIComponent(s.slug)}`)
                              .then((r) => r.json())
                              .then((data) => {
                                if (data.checkpoints && Array.isArray(data.checkpoints) && data.checkpoints.length > 0) {
                                  setCheckpoints(data.checkpoints);
                                }
                              })
                              .catch(() => {});
                          }}
                          className={cn(
                            "group flex items-center justify-between rounded-md border border-line bg-surface-raised p-3 text-left transition-colors duration-100 hover:border-line-strong hover:bg-surface-hover",
                            focusRing,
                          )}
                        >
                          <div className="min-w-0">
                            <span className="block truncate text-body-sm font-semibold text-fg">{s.name}</span>
                            <span className="font-data text-caption text-fg-subtle">/{s.slug}</span>
                          </div>
                          <ChevronRight className="size-4 shrink-0 text-fg-subtle group-hover:text-fg" />
                        </button>
                      ))}
                    </div>
                  </Card>
                ) : targetScript ? (
                  <Card variant="inset" className="flex items-center justify-between gap-2 px-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2 text-body-sm text-fg-muted">
                      <Lock className="size-3.5 shrink-0 text-fg-subtle" />
                      <span className="truncate">
                        Script: <strong className="font-semibold text-fg">{targetScript.name}</strong>{" "}
                        <span className="font-data text-caption text-fg-subtle">/{targetScript.slug}</span>
                      </span>
                    </div>
                    {availableScripts.length > 1 && (
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => {
                          setScriptSlug("");
                          setTargetScript(null);
                          setCompletedCpIds([]);
                          setActiveCpIndex(0);
                          setClaimToken(null);
                          setCurrentStepToken(null);
                        }}
                      >
                        Change
                      </Button>
                    )}
                  </Card>
                ) : null}

                {claimMethod === "discord_oauth" && (
                  (() => {
                    const signedIn = Boolean(discordMe?.signed_in);
                    const st = discordMe?.status;
                    const unavailable = Boolean(discordMe && !discordMe.available);
                    return (
                      <Card variant="inset" className="space-y-3 p-4">
                        {unavailable && (
                          <Alert tone="warning" icon={<AlertCircle />}>
                            Discord sign-in isn&apos;t set up yet. Please check back soon.
                          </Alert>
                        )}

                        {!signedIn ? (
                          /* ONE button: it sends them to Discord to authorize; after that we
                             auto-detect when they've joined + verified in the server. */
                          <>
                            <p className="text-body-sm text-fg-muted">
                              Verify with Discord to get your key. You&apos;ll need to be in our server and verified.
                            </p>
                            <a
                              href={unavailable ? undefined : discordStartUrl()}
                              aria-disabled={unavailable}
                              className={buttonClasses({
                                variant: "primary",
                                size: "lg",
                                className: cn(
                                  "w-full bg-[#5865F2] text-white hover:bg-[#4752C4] active:bg-[#4752C4]",
                                  unavailable && "pointer-events-none opacity-50",
                                ),
                              })}
                            >
                              <span>Verify with Discord</span>
                              <ArrowRight />
                            </a>
                          </>
                        ) : st === "verified" ? (
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-body-sm text-success-text">
                              <CheckCircle2 className="size-4 shrink-0" />
                              {discordMe?.first_key_free ? (
                                <span>
                                  Verified as <strong>{discordMe?.tag}</strong>. Unlocking your key...
                                </span>
                              ) : (
                                <span>
                                  You&apos;re already verified as <strong>{discordMe?.tag}</strong>. Complete the tasks
                                  below to claim this key.
                                </span>
                              )}
                            </div>
                            <Button variant="ghost" size="xs" onClick={signOutDiscord}>
                              Not you?
                            </Button>
                          </div>
                        ) : (
                          /* Signed in, but not a verified member yet. Show the invite and poll
                             automatically — the moment they join + verify, the key is claimed. */
                          <div className="space-y-3">
                            <div className="flex items-start gap-2">
                              <RefreshCw className="mt-0.5 size-4 shrink-0 animate-spin text-accent-text motion-reduce:animate-none" />
                              <div className="min-w-0">
                                <p className="text-body-sm font-semibold text-fg">
                                  {st === "not_member"
                                    ? "Join our server to finish"
                                    : st === "error"
                                    ? "Checking your membership..."
                                    : "Verify in our server to finish"}
                                </p>
                                <p className="text-caption text-fg-subtle">
                                  Signed in as {discordMe?.tag}.{" "}
                                  {st === "error"
                                    ? "Discord is busy, retrying..."
                                    : "This page unlocks by itself once you're verified."}
                                </p>
                              </div>
                            </div>

                            {st !== "error" && (
                              <ol className="space-y-1 text-body-sm text-fg-muted">
                                <li className={cn(st !== "not_member" && "text-success-text")}>
                                  1. Join our Discord server{st !== "not_member" ? " ✓" : ""}
                                </li>
                                <li>
                                  2. Open the <strong className="text-fg">#verify</strong> channel and press{" "}
                                  <strong className="text-fg">Verify</strong>
                                </li>
                                <li>3. Come back to this page</li>
                              </ol>
                            )}

                            {st === "not_member" ? (
                              <a
                                href={discordInvite}
                                target="_blank"
                                rel="noreferrer"
                                className={buttonClasses({
                                  variant: "primary",
                                  size: "lg",
                                  className: "w-full bg-[#5865F2] text-white hover:bg-[#4752C4] active:bg-[#4752C4]",
                                })}
                              >
                                <span>Join Discord server</span>
                                <ExternalLink />
                              </a>
                            ) : (
                              <a
                                href={discordMe?.verify_url || discordInvite}
                                target="_blank"
                                rel="noreferrer"
                                className={buttonClasses({
                                  variant: "primary",
                                  size: "lg",
                                  className: "w-full bg-[#5865F2] text-white hover:bg-[#4752C4] active:bg-[#4752C4]",
                                })}
                              >
                                <span>{discordMe?.verify_url ? "Open #verify in Discord" : "Open Discord"}</span>
                                <ExternalLink />
                              </a>
                            )}
                            <p className="text-caption text-fg-subtle">
                              Pressed Verify and nothing happened? Make sure you&apos;re signed in to the same Discord
                              account as <strong>{discordMe?.tag}</strong>, or ask for help in the server.
                            </p>

                            <div className="flex items-center justify-between gap-2 border-t border-line pt-2">
                              <Button variant="secondary" size="xs" onClick={refreshDiscordMe} disabled={discordChecking}>
                                <RefreshCw className={discordChecking ? "animate-spin motion-reduce:animate-none" : undefined} />
                                <span>Check now</span>
                              </Button>
                              <Button variant="ghost" size="xs" onClick={signOutDiscord}>
                                Use a different account
                              </Button>
                            </div>
                          </div>
                        )}
                      </Card>
                    );
                  })()
                )}

                {/* Checkpoints: the only step in checkpoint mode; step 2 (after Discord) in Discord mode */}
                {(claimMethod !== "discord_oauth" || (discordVerified && !discordFreeKey)) && (
                  /* Checkpoints List */
                  <div className="space-y-2">
                    <div className="mb-1 flex items-center justify-between text-body-sm">
                      <span className="text-fg-muted">Checkpoints</span>
                      <span className="font-data text-caption text-fg-muted">
                        <span className={cn(allCheckpointsDone ? "text-success-text" : "text-fg")}>
                          {checkpoints.filter((cp) => completedCpIds.includes(cp.id)).length}
                        </span>{" "}
                        of {checkpoints.length} completed
                      </span>
                    </div>

                    {workinkSuccessMessage && (
                      <Alert tone="success" icon={<CheckCircle2 />}>
                        {workinkSuccessMessage}
                      </Alert>
                    )}

                    <ol className="space-y-2">
                      {checkpoints.map((cp, idx) => {
                        const isCompleted = completedCpIds.includes(cp.id);
                        const isCurrent = idx === activeCpIndex && !isCompleted;
                        const isLocked = idx > activeCpIndex && !isCompleted;
                        const isWorkink = Boolean(
                          cp.duration_seconds === 0 ||
                          cp.url?.includes("work.ink") ||
                          cp.url?.includes("workink.net") ||
                          (cp as any).is_workink
                        );

                        return (
                          <li
                            key={cp.id}
                            aria-current={isCurrent ? "step" : undefined}
                            className={cn(
                              "rounded-lg border p-3.5 transition-colors",
                              isCompleted
                                ? "border-success/25 bg-success/[0.05]"
                                : isCurrent
                                ? "border-accent/45 bg-accent/[0.05]"
                                : "border-line bg-surface",
                              isLocked && "opacity-60",
                            )}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div className="flex min-w-0 items-center gap-3">
                                <div
                                  className={cn(
                                    "flex size-7 shrink-0 items-center justify-center rounded-md font-data text-caption font-semibold",
                                    isCompleted
                                      ? "bg-success/15 text-success-text"
                                      : isCurrent
                                      ? "bg-accent text-accent-fg"
                                      : "bg-surface-active text-fg-subtle",
                                  )}
                                >
                                  {isCompleted ? <Check className="size-4" /> : idx + 1}
                                </div>

                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <h4
                                      className={cn(
                                        "truncate text-body-sm font-semibold",
                                        isCompleted ? "text-success-text" : isCurrent ? "text-fg" : "text-fg-muted",
                                      )}
                                    >
                                      {cp.title}
                                    </h4>
                                    {isWorkink && (
                                      <Badge>
                                        <WorkinkLogo className="h-3.5 w-3.5 flex-shrink-0" />
                                        Work.ink
                                      </Badge>
                                    )}
                                  </div>
                                  <p className="truncate text-caption text-fg-subtle">
                                    {isCompleted
                                      ? isWorkink
                                        ? "Verified by Work.ink"
                                        : "Completed"
                                      : isWorkink
                                      ? workinkOpenedCpId === cp.id
                                        ? "Task in progress. Complete on Work.ink to unlock automatically..."
                                        : "Complete Work.ink task (No timer required)"
                                      : isCurrent && timerRunning
                                      ? `Wait ${currentTimer}s on the destination task page...`
                                      : `Visit task and spend ${cp.duration_seconds}s.`}
                                  </p>
                                </div>
                              </div>

                              <div className="shrink-0">
                                {isCompleted ? (
                                  <Badge tone="success">
                                    <CheckCircle2 className="size-3" />
                                    Done
                                  </Badge>
                                ) : isCurrent ? (
                                  workinkVerifying || verifyingStep ? (
                                    <Badge tone="accent" className="h-7 px-2.5">
                                      <RefreshCw className="size-3 animate-spin motion-reduce:animate-none" />
                                      Verifying
                                    </Badge>
                                  ) : isWorkink ? (
                                    workinkOpenedCpId === cp.id ? (
                                      <div className="flex items-center gap-1.5">
                                        <Button
                                          variant="secondary"
                                          size="xs"
                                          onClick={() => handleStartCheckpoint(cp, idx)}
                                          title="Reopen link"
                                        >
                                          <ExternalLink />
                                          <span>Reopen</span>
                                        </Button>
                                        <Badge tone="accent" className="motion-safe:animate-pulse">
                                          <WorkinkLogo className="h-3 w-3 flex-shrink-0" />
                                          Awaiting task
                                        </Badge>
                                      </div>
                                    ) : (
                                      <Button variant="primary" size="sm" onClick={() => handleStartCheckpoint(cp, idx)}>
                                        <WorkinkLogo className="h-3.5 w-3.5 flex-shrink-0" />
                                        <span>Go to Work.ink</span>
                                      </Button>
                                    )
                                  ) : timerRunning ? (
                                    <Badge mono className="h-7 px-2.5 text-caption">
                                      <Clock className="size-3.5 text-fg-subtle" />
                                      {currentTimer}s
                                    </Badge>
                                  ) : currentStepToken ? (
                                    <Button variant="primary" size="sm" onClick={() => handleVerifyCurrentStep()}>
                                      <Check />
                                      <span>Verify task</span>
                                    </Button>
                                  ) : (
                                    <Button variant="primary" size="sm" onClick={() => handleStartCheckpoint(cp, idx)}>
                                      <span>Visit task</span>
                                      <ExternalLink />
                                    </Button>
                                  )
                                ) : (
                                  <span className="flex items-center gap-1 text-caption text-fg-disabled">
                                    <Lock className="size-3" />
                                    Locked
                                  </span>
                                )}
                              </div>
                            </div>

                            {!isWorkink && isCurrent && timerRunning && currentTimer !== null && (
                              <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-line">
                                <div
                                  className="h-1 bg-accent transition-all duration-1000"
                                  style={{
                                    width: `${
                                      ((cp.duration_seconds - currentTimer) /
                                        cp.duration_seconds) *
                                      100
                                    }%`,
                                  }}
                                />
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}

                {/* Final Claim Section: first Discord key is claimed automatically; otherwise the slider */}
                {claimMethod === "discord_oauth" && discordFreeKey ? (
                  !scriptSlug ? (
                    <Card variant="inset" className="p-4 text-center text-body-sm text-fg-muted">
                      Pick a script above to get your key.
                    </Card>
                  ) : error && !loading ? (
                    <Button
                      variant="primary"
                      size="lg"
                      className="w-full"
                      onClick={() => {
                        autoClaimedRef.current = true;
                        void handleClaimKey();
                      }}
                    >
                      <RefreshCw />
                      <span>Try again</span>
                    </Button>
                  ) : (
                    <Card variant="inset" className="flex items-center justify-center gap-2 p-4 text-body-sm text-fg-muted">
                      <RefreshCw className="size-4 animate-spin text-accent-text motion-reduce:animate-none" />
                      <span>{loading ? "Allocating your key..." : "Getting your key..."}</span>
                    </Card>
                  )
                ) : claimMethod !== "discord_oauth" || discordVerified ? (
                  allCheckpointsDone && claimToken ? (
                    /* Interactive Slide-to-Claim to prevent automated headless bypass bots */
                    <div className="space-y-2 pt-1">
                      <div className="flex items-center justify-between gap-2 px-0.5 text-body-sm">
                        <span className="flex items-center gap-1.5 font-medium text-success-text">
                          <CheckCircle2 className="size-3.5" /> All tasks completed
                        </span>
                        <span className="text-caption text-fg-subtle">Drag the slider to unlock your key</span>
                      </div>
                      <SlideToClaim
                        onComplete={handleClaimKey}
                        disabled={loading}
                        loading={loading}
                      />
                    </div>
                  ) : (
                    <Card variant="inset" className="space-y-1 p-4 text-center">
                      <div className="flex items-center justify-center gap-2 text-body-sm font-medium text-fg-muted">
                        <Lock className="size-3.5 text-fg-subtle" />
                        <span>Slider locked</span>
                      </div>
                      <p className="text-caption text-fg-subtle">
                        Complete the checkpoint tasks above to unlock the slider and claim your key.
                      </p>
                    </Card>
                  )
                ) : (
                  <Card variant="inset" className="space-y-1 p-4 text-center">
                    <div className="flex items-center justify-center gap-2 text-body-sm font-medium text-fg-muted">
                      <Lock className="size-3.5 text-fg-subtle" />
                      <span>Tasks locked</span>
                    </div>
                    <p className="text-caption text-fg-subtle">
                      Verify with Discord first. The checkpoint tasks unlock right after.
                    </p>
                  </Card>
                )}
              </div>
            )}

            {/* STAGE 2: CLAIMED */}
            {step === "claimed" && claimedKey && (
              <div className="space-y-4">
                <Alert
                  tone={alreadyClaimed ? "warning" : "success"}
                  role="status"
                  icon={alreadyClaimed ? <Key /> : <ShieldCheck />}
                  title={alreadyClaimed ? "You already have a key" : "License key generated"}
                >
                  {alreadyClaimed
                    ? claimedMessage || "You already have an active key for this script. Copy it into your script."
                    : "Your key is ready. It locks to the first device that runs it."}
                </Alert>

                {/* Key Display */}
                <div className="flex items-center justify-between gap-3 rounded-lg border border-line-strong bg-canvas py-2 pl-3.5 pr-2">
                  <div className="select-all truncate font-data text-body font-semibold tracking-wide text-fg">
                    {claimedKey}
                  </div>
                  <Button variant="primary" size="sm" onClick={copyKey} aria-live="polite">
                    {copied ? (
                      <>
                        <Check />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy />
                        <span>Copy</span>
                      </>
                    )}
                  </Button>
                </div>

                {/* Key Metadata */}
                <dl className="grid grid-cols-2 gap-2">
                  <Card variant="inset" className="px-3 py-2.5">
                    <dt className="text-caption text-fg-subtle">Bound IP</dt>
                    <dd className="truncate font-data text-body-sm text-fg">{boundIp || "Your network"}</dd>
                  </Card>
                  <Card variant="inset" className="px-3 py-2.5">
                    <dt className="text-caption text-fg-subtle">Status</dt>
                    <dd className="mt-0.5">
                      <Badge tone="success" dot>
                        Active
                      </Badge>
                    </dd>
                  </Card>
                </dl>

                {/* Device (HWID) reset self-service: the key re-binds to whichever device runs it next */}
                <div className="border-t border-line pt-4">
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={handleResetIp}
                    disabled={ipResetting}
                    className="w-full"
                  >
                    <RefreshCw className={ipResetting ? "animate-spin motion-reduce:animate-none" : undefined} />
                    <span>{ipResetting ? "Resetting device lock..." : "Move key to a new device"}</span>
                  </Button>
                  <p className="mt-1.5 text-center text-caption text-fg-subtle">
                    Your key locks to the first device and Roblox account that runs it. You can move it once every 12 hours.
                  </p>

                  {ipResetStatus && (
                    <Alert
                      tone={ipResetStatus.type === "success" ? "success" : "danger"}
                      icon={ipResetStatus.type === "success" ? <CheckCircle2 /> : <AlertCircle />}
                      className="mt-2"
                    >
                      {ipResetStatus.message}
                    </Alert>
                  )}
                </div>

                {/* Discord Help */}
                <div className="pt-1 text-center">
                  <a
                    href={discordInvite}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-sm text-body-sm text-accent-text underline-offset-2 hover:underline",
                      focusRing,
                    )}
                  >
                    <span>Need help with your key? Join Discord</span>
                    <ExternalLink className="size-3" />
                  </a>
                </div>
              </div>
            )}
          </Card>
        </div>
      </main>
    </div>
  );
}
