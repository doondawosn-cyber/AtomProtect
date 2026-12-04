// app/page.tsx — public homepage.
// Design: "containment". The page lives in the deep blue of a reactor pool (the brand accent is
// Cherenkov blue); headings are set in a condensed industrial face; the one animated moment is the
// hero panel sealing a real script into real AtomProtect VM output.
import Link from "next/link";
import { headers } from "next/headers";
import { ExternalLink, Lock } from "lucide-react";
import Navbar from "@/components/Navbar";
import ClaimScriptModal, { ScriptSummary } from "@/components/ClaimScriptModal";
import ContainmentPanel from "@/components/home/ContainmentPanel";
import ContainmentRings from "@/components/home/ContainmentRings";
import ScriptDirectory, { type DirectoryEntry } from "@/components/home/ScriptDirectory";
import { dbService } from "@/lib/store";
import { LogoMark, buttonClasses } from "@/components/ui";
import { cn, focusRing } from "@/lib/utils";

export const revalidate = 0;

const STEPS = [
  { title: "Pick a script", body: "Choose the script you want from the list below, or tap Get a key." },
  { title: "Finish the checkpoints", body: "A few short tasks. Keep the claim page open while a timer runs; it's checked on our server." },
  { title: "Copy your key", body: "Your key appears on the page right away. It works for that script only." },
  { title: "Paste it in game", body: "Run the loadstring in your executor and paste the key when the loader asks." },
] as const;

/** Public origin for the copyable loadstrings (validated Host header, production fallback). */
async function siteOrigin(): Promise<string> {
  const h = await headers();
  const host = (h.get("host") || "").toLowerCase();
  const proto = (h.get("x-forwarded-proto") || "").split(",")[0].trim();
  if (/^[a-z0-9.-]{1,253}(:\d{1,5})?$/.test(host)) {
    const scheme = proto === "http" || proto === "https" ? proto : host.startsWith("localhost") ? "http" : "https";
    return `${scheme}://${host}`;
  }
  return "https://www.atomprotect.app";
}

export default async function HomePage() {
  const [settings, allScripts, allHubs, statusPage, origin] = await Promise.all([
    dbService.getSettings(),
    // Metadata only: the public landing page must never pull every script's multi-MB payload columns.
    dbService.getScriptsLite(),
    dbService.getHubs().catch(() => []),
    dbService.getStatusPage().catch(() => null),
    siteOrigin(),
  ]);

  const liveScripts = (allScripts || []).filter((s) => s.is_active !== false);

  // Every active script (hub members included) stays claimable from the "Get a key" picker.
  const activeScripts: ScriptSummary[] = liveScripts.map((s) => ({
    id: s.id,
    name: s.name,
    slug: s.slug,
    use_auth: s.use_auth !== false,
    watermark_text: s.watermark_text,
  }));

  // The directory shows each hub as ONE row (its games live on /hubs/<slug>) plus standalone scripts.
  const hubs = (allHubs || [])
    .filter((h) => h.is_active !== false)
    .map((h) => ({ ...h, count: liveScripts.filter((s) => s.hub_id === h.id).length }))
    .filter((h) => h.count > 0);
  const hubIds = new Set(hubs.map((h) => h.id));
  const directory: DirectoryEntry[] = [
    ...hubs.map((h) => ({ kind: "hub" as const, id: h.id, name: h.name, slug: h.slug, count: h.count })),
    ...liveScripts
      .filter((s) => !s.hub_id || !hubIds.has(s.hub_id))
      .map((s) => ({ kind: "script" as const, id: s.id, name: s.name, slug: s.slug, needsKey: s.use_auth !== false })),
  ];

  const discordUrl =
    settings.discord_invite_url &&
    settings.discord_invite_url !== "https://discord.gg/" &&
    settings.discord_invite_url !== "https://discord.gg/yourserver"
      ? settings.discord_invite_url
      : "https://discord.gg/Ecdp5sBhcz";

  const rules = [
    "One key per person for each script.",
    "A key locks to the first device and Roblox account that runs it.",
    "Sharing a key, or trying to bypass the checkpoints, gets it revoked.",
    ...(settings.vpn_detection_enabled ? ["Turn off VPNs and proxies before claiming a key."] : []),
  ];

  return (
    <div className="flex min-h-screen flex-col bg-pool text-fg">
      <Navbar
        scripts={activeScripts}
        discordUrl={discordUrl}
        status={statusPage && !statusPage.unavailable ? statusPage.overall : undefined}
      />

      {/* Hero */}
      <section className="bg-cherenkov relative overflow-hidden">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 pb-20 pt-14 sm:px-6 sm:pt-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-14 lg:pb-28 lg:pt-24">
          <div>
            <h1 className="font-display text-[64px] font-extrabold leading-[0.86] tracking-[-0.01em] text-fg [font-variation-settings:'opsz'_72] sm:text-[92px] lg:text-[108px]">
              Sealed scripts for Roblox.
            </h1>
            <p className="mt-6 max-w-[34rem] text-[16px] leading-[26px] text-lead sm:text-[17px] sm:leading-[28px]">
              AtomProtect runs every script inside its own virtual machine and locks each key to one device. Pick a
              script, finish a few quick checkpoints, and you&apos;re in.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <ClaimScriptModal scripts={activeScripts} buttonText="Get a key" variant="primary" size="lg" />
              <a href={discordUrl} target="_blank" rel="noreferrer" className={buttonClasses({ variant: "secondary", size: "lg" })}>
                <span>Join the Discord</span>
                <ExternalLink className="text-fg-subtle" />
              </a>
            </div>
          </div>

          <ContainmentPanel />
        </div>
      </section>

      {/* How to get a key: a real sequence, so it's numbered */}
      <section id="how" className="scroll-mt-16 border-t border-accent/10">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <h2 className="font-display text-[44px] font-bold leading-none text-fg sm:text-[56px]">Getting a key</h2>
          <ol className="relative mt-12 grid gap-10 md:grid-cols-4 md:gap-6">
            <span aria-hidden className="absolute left-[19px] top-10 h-[calc(100%-2.5rem)] w-px bg-gradient-to-b from-accent/50 to-accent/0 md:left-10 md:right-0 md:top-[19px] md:h-px md:w-auto md:bg-gradient-to-r" />
            {STEPS.map((s, i) => (
              <li key={s.title} className="relative flex gap-4 md:block">
                <span className="relative z-10 flex size-10 shrink-0 items-center justify-center rounded-full border border-accent/40 bg-pool font-display text-[22px] font-bold text-accent-text">
                  {i + 1}
                </span>
                <div className="md:mt-5">
                  <h3 className="text-title font-semibold text-fg">{s.title}</h3>
                  <p className="mt-1.5 max-w-[30ch] text-body-sm text-lead">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Script directory */}
      <section id="scripts" className="scroll-mt-16 border-t border-accent/10 bg-shield/30">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="mb-8 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <h2 className="font-display text-[44px] font-bold leading-none text-fg sm:text-[56px]">Scripts</h2>
            <p className="max-w-sm text-body-sm text-lead">Copy a loadstring to run it, or get a key first if it needs one.</p>
          </div>
          <ScriptDirectory entries={directory} origin={origin} discordUrl={discordUrl} />
        </div>
      </section>

      {/* Protection layers */}
      <section id="protection" className="scroll-mt-16 border-t border-accent/10">
        <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="mb-12 max-w-2xl">
            <h2 className="font-display text-[44px] font-bold leading-none text-fg sm:text-[56px]">Five layers around every script</h2>
            <p className="mt-4 text-body text-lead">
              Each layer stops a different way of getting a script without a key, from bypassing the checkpoints to dumping
              the code mid-game.
            </p>
          </div>
          <ContainmentRings />
        </div>
      </section>

      {/* Rules */}
      <section className="mt-auto border-t border-accent/10 bg-shield/30">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-16 sm:px-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          <div>
            <h2 className="font-display text-[36px] font-bold leading-none text-fg">House rules</h2>
            <ul className="mt-5 space-y-2.5">
              {rules.map((r) => (
                <li key={r} className="flex gap-3 text-body-sm text-fg-muted">
                  <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
                  {r}
                </li>
              ))}
            </ul>
          </div>
          {settings.tos_content ? (
            <div className="max-h-72 overflow-y-auto whitespace-pre-line rounded-xl border border-accent/15 bg-pool/60 p-5 text-body-sm text-lead">
              {settings.tos_content}
            </div>
          ) : null}
        </div>
      </section>

      {/* Footer (lock icon is the staff console link) */}
      <footer className="border-t border-accent/10 px-4 py-6 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 text-caption text-lead">
          <span className="flex items-center gap-2">
            <LogoMark size={14} tone="mono" className="text-lead" />
            &copy; {new Date().getFullYear()} AtomProtect
          </span>
          <div className="flex items-center gap-4">
            <Link href="/status" className={cn("rounded-sm transition-colors hover:text-fg", focusRing)}>
              Status
            </Link>
            <a href={discordUrl} target="_blank" rel="noreferrer" className={cn("rounded-sm transition-colors hover:text-fg", focusRing)}>
              Discord
            </a>
            <Link
              href="/login"
              className={cn("rounded-sm p-1 text-lead/50 transition-colors hover:text-fg-muted", focusRing)}
              title="Staff console"
              aria-label="Staff console"
            >
              <Lock className="size-3" />
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
