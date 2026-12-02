// app/api/auth/probe/route.ts
import { NextRequest, NextResponse } from "next/server";
import { publicError } from "@/lib/http-errors";
import { dbService } from "@/lib/store";
import { generateLuaLoader } from "@/lib/lua-generator";
import { getClientIp, normalizeIp } from "@/lib/ip";
import { wrapPolymorphicLuau } from "@/lib/polymorphic";
import { obfuscateLuauVM, verifyLuauBytecode } from "@/lib/obfuscator";
import crypto from "crypto";

const PROBE_TIMEOUT_MS = 60 * 1000; // 60 seconds

// In-memory Stage 1 Auth GUI VM cache to eliminate server re-compilation CPU load
const stage1VmCache = new Map<string, { payload: string; cachedAt: number }>();
const STAGE1_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

function cleanupOldSessions() {
  // Probe sessions now live in Postgres with their own expiry (pruned by the nightly cron),
  // so there is nothing to clean up in process memory any more. Kept as a no-op for the callers.
}

// Flags that are considered "hard" evidence of an ACTIVE running spy/interceptor tool.
// Standard executor APIs (dumpstring, rconsolename, saveinstance, etc.) are NOT in this list.
const HARD_FLAG_PREFIXES = [
  "namecall_spy_active",       // Live __namecall Lua-closure override, confirmed dual-signal
  "loadstring_replaced_live",  // loadstring replaced mid-session, deviates from boot baseline
  "active_spy_",               // Running spy tool instance (SimpleSpy, Hydroxide, GGSpy, etc.)
];

// How many distinct HARD flags must be present before the server takes any enforcement action.
// A single hard flag is logged only. Two or more trigger a soft-reject (no ban, no bypass record).
// A ban/bypass record is only written if 3+ distinct hard flags are confirmed.
const DUAL_CONFIRM_THRESHOLD = 2;
const BAN_THRESHOLD = 3;

function classifyFlags(tamperFlags: string[]): {
  hardCount: number;
  isBanworthy: boolean;
  isDualConfirmed: boolean;
  flagSummary: string;
} {
  const hardFlags = tamperFlags.filter((f) =>
    HARD_FLAG_PREFIXES.some((prefix) => f.startsWith(prefix))
  );

  return {
    hardCount: hardFlags.length,
    isDualConfirmed: hardFlags.length >= DUAL_CONFIRM_THRESHOLD,
    isBanworthy: hardFlags.length >= BAN_THRESHOLD,
    flagSummary: hardFlags.join(", "),
  };
}

/**
 * GET /api/auth/probe?slug=...
 * Issues a dynamic, randomized pre-flight challenge suite.
 */
export async function GET(req: NextRequest) {
  cleanupOldSessions();
  const { searchParams } = new URL(req.url);
  const slugParam = (searchParams.get("slug") || "").trim().toLowerCase();
  const hubParam = (searchParams.get("hub") || "").trim().toLowerCase();

  if (!slugParam && !hubParam) {
    return NextResponse.json({ error: "Script slug required." }, { status: 400 });
  }

  // Hub-scoped probe: the challenge session is keyed by the hub's slug; verify resolves it
  // back to the hub. (A hub slug has no scripts row, so the standard script lookup is skipped.)
  let slug: string;
  if (hubParam) {
    const hub = await dbService.getHubBySlug(hubParam);
    if (!hub || hub.is_active === false) {
      return NextResponse.json({ error: "Hub not found." }, { status: 404 });
    }
    slug = hub.slug;
  } else {
    slug = slugParam;
    const script = await dbService.getScriptMetaBySlug(slug);
    if (!script) {
      return NextResponse.json({ error: "Script not found." }, { status: 404 });
    }
  }

  const clientIp = getClientIp(req);
  // Bound the number of challenge sessions one IP can mint (each is a DB row).
  if (!(await dbService.rateLimit("probe", normalizeIp(clientIp), 30, 60))) {
    return NextResponse.json({ error: "Too many requests." }, { status: 429, headers: { "Retry-After": "60" } });
  }
  const sessionId = "ps_" + crypto.randomBytes(16).toString("hex");
  const salt = crypto.randomBytes(8).toString("hex");
  const seed = Math.floor(Math.random() * 900000) + 100000;
  const rounds = (seed % 5) + 3; // 3 to 7 rounds

  let acc = (seed ^ 0x5f3759df) >>> 0;
  for (let i = 1; i <= rounds; i++) {
    acc = ((acc * 31) ^ (i * 17)) >>> 0;
  }
  const expectedArithmetic = acc % 1000003;

  // Stored in Postgres (not process memory) so the POST that answers this challenge can be served
  // by a different serverless instance than the GET that issued it.
  await dbService.createProbeSession({
    session_id: sessionId,
    slug,
    salt,
    expected: expectedArithmetic,
    ip: normalizeIp(clientIp),
    ttlSeconds: PROBE_TIMEOUT_MS / 1000,
  });

  return NextResponse.json({
    session_id: sessionId,
    salt,
    timestamp: Math.floor(Date.now() / 1000),
    challenges: [
      { type: "arithmetic", seed, rounds },
      { type: "closure_assert", targets: ["math.abs", "string.find", "table.insert"] },
      { type: "env_check", checks: ["namecall_native", "loadstring_pcount"] },
    ],
  });
}

/**
 * POST /api/auth/probe
 * Evaluates client attestation and delivers Gateway Access Token + Encrypted Auth Loader.
 *
 * False-Positive Protection Matrix:
 * â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
 * â”‚ Scenario                         â”‚ Hard Flags          â”‚ Server Action           â”‚
 * â”œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¤
 * â”‚ Normal executor API present      â”‚ 0 (not flagged)     â”‚ Pass â€” proceed normally â”‚
 * â”‚ Ambiguous / single soft signal   â”‚ 0-1 hard flag       â”‚ Log only â€” still pass   â”‚
 * â”‚ Dual-confirmed spy tool active   â”‚ 2 hard flags        â”‚ Soft block â€” no ban     â”‚
 * â”‚ Triple-confirmed active attack   â”‚ 3+ hard flags       â”‚ Hard block + log bypass â”‚
 * â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
 */
export async function POST(req: NextRequest) {
  cleanupOldSessions();
  const clientIp = getClientIp(req);

  try {
    const body = await req.json();
    const { session_id, slug, hwid, solutions, tamper_flags, c_signature } = body;

    if (!session_id || !slug) {
      return NextResponse.json({ error: "Invalid probe payload." }, { status: 400 });
    }

    if (typeof session_id !== "string" || typeof slug !== "string") {
      return NextResponse.json({ error: "Invalid probe payload." }, { status: 400 });
    }

    // Single-use: consumeProbeSession atomically returns and deletes the session.
    const session = await dbService.consumeProbeSession(session_id);
    if (!session) {
      return NextResponse.json({ error: "Probe session expired or invalid." }, { status: 403 });
    }

    if (session.slug !== slug.trim().toLowerCase()) {
      return NextResponse.json({ error: "Session script mismatch." }, { status: 403 });
    }

    // 1. Evaluate Tamper Flags with dual-confirmation threshold
    if (Array.isArray(tamper_flags) && tamper_flags.length > 0) {
      const { hardCount, isDualConfirmed, isBanworthy, flagSummary } = classifyFlags(tamper_flags);

      if (isBanworthy) {
        // 3+ distinct hard signals = active confirmed attack â†’ log bypass attempt
        console.warn(`[Security] Hard block: ${clientIp} | Flags: ${flagSummary}`);
        // Fire-and-forget â€” do not await, do not let this slow down legitimate users
        dbService.recordBypassAttempt(
          clientIp,
          hwid || null,
          slug,
          "Pre-Flight Probe: Active Spy Tool Confirmed (" + flagSummary + ")"
        ).catch(() => {});

        return NextResponse.json(
          { blocked: true, error: "Access Denied: Active interception tool detected." },
          { status: 403 }
        );
      }

      if (isDualConfirmed) {
        // 2 hard signals = soft block, log only, no ban record (prevents false-positive bans)
        console.warn(`[Security] Soft block (no ban): ${clientIp} | Flags: ${flagSummary}`);
        return NextResponse.json(
          { blocked: true, error: "Access Denied: Environment integrity check failed." },
          { status: 403 }
        );
      }

      // 0-1 hard flags = ambiguous single signal, likely executor quirk â€” allow through, log softly
      console.info(`[Security] Soft flag (ignored): ${clientIp} | Flags: ${tamper_flags.join(", ")} | Hard: ${hardCount}`);
      // Deliberately fall through and allow access â€” no block, no ban record
    }

    // 2. Validate arithmetic challenge solution
    const arithmeticSolution = solutions?.arithmetic;
    if (typeof arithmeticSolution !== "number" || arithmeticSolution !== session.expected) {
      console.warn(`[Security] Challenge mismatch from ${clientIp}. Expected ${session.expected}, got ${arithmeticSolution}`);
      return NextResponse.json(
        { error: "Access Denied: Challenge attestation mismatch." },
        { status: 403 }
      );
    }

    // 3. Issue Gateway Access Token
    const gatewayToken = await dbService.createProbeToken({
      script_slug: slug,
      ip_address: clientIp,
      hwid: hwid || null,
      challenge_seed: session.salt,
      expires_in_sec: 120,
    });

    // 4. Retrieve Script (or Hub) & Loader Config
    const script = await dbService.getScriptMetaBySlug(slug);
    const hub = script ? null : await dbService.getHubBySlug(slug);
    if (!script && !hub) {
      return NextResponse.json({ error: "Script not found." }, { status: 404 });
    }

    const protocol = req.headers.get("x-forwarded-proto") || "http";
    const host = req.headers.get("host") || "localhost:3000";
    const baseUrl = `${protocol}://${host}`;

    const loaderConfigId = script ? script.loader_config_id : hub?.loader_config_id;
    let loaderConfig = null;
    if (loaderConfigId) {
      loaderConfig = await dbService.getLoaderConfigById(loaderConfigId);
    }
    if (!loaderConfig) {
      const configs = await dbService.getLoaderConfigs();
      loaderConfig = configs[0];
    }

    const rawLoaderLua = generateLuaLoader(baseUrl, slug, {
      brand_name:          loaderConfig?.brand_name || "AERO AUTH",
      title:               loaderConfig?.title || "Key System",
      accent_color:        loaderConfig?.accent_color || "#00a2ff",
      background_color:    loaderConfig?.background_color || "#16161e",
      card_color:          loaderConfig?.card_color || "#21222e",
      text_color:          loaderConfig?.text_color || "#ffffff",
      subtext_color:       loaderConfig?.subtext_color || "#9ca3af",
      corner_radius:       loaderConfig?.corner_radius ?? 10,
      frame_width:         loaderConfig?.frame_width || 360,
      frame_height:        loaderConfig?.frame_height || 250,
      font_face:           loaderConfig?.font_face || "GothamMedium",
      custom_subtitle:     loaderConfig?.custom_subtitle || "Enter your license key below",
      key_placeholder:     loaderConfig?.key_placeholder || "Paste your license key here...",
      verify_button_text:  loaderConfig?.verify_button_text || "VERIFY KEY",
      claim_button_text:   loaderConfig?.claim_button_text || "CLAIM YOUR KEY (COPY LINK)",
      show_discord_button: loaderConfig?.show_discord_button,
      discord_button_text: loaderConfig?.discord_button_text,
      discord_invite_url:  loaderConfig?.discord_invite_url,
      watermark_text:      script?.watermark_text || loaderConfig?.watermark_text || "AERO PROTECT",
      show_watermark:      (script ? script.show_watermark !== false : true) && loaderConfig?.show_watermark !== false,
      layout_positions:    loaderConfig?.layout_positions,
    });

    // Protect Stage 1 Auth GUI with Luau VM Obfuscation
    // Cached in-memory per baseUrl:slug:loaderConfig to deliver < 2ms instant responses
    const cacheKey = `${baseUrl}:${slug}:${loaderConfig?.id || "default"}`;
    const cached = stage1VmCache.get(cacheKey);
    let finalLoaderPayload: string;

    if (cached && Date.now() - cached.cachedAt < STAGE1_CACHE_TTL_MS) {
      finalLoaderPayload = cached.payload;
    } else {
      try {
        const vmResult = await obfuscateLuauVM(rawLoaderLua, { preset: "balanced" });
        if (vmResult.ok) {
          const verify = verifyLuauBytecode(vmResult.output);
          if (verify.ok) {
            finalLoaderPayload = vmResult.output;
            stage1VmCache.set(cacheKey, { payload: finalLoaderPayload, cachedAt: Date.now() });
          } else {
            const loaderWithToken = `--[[ AERO GATEWAY AUTHORIZED PAYLOAD ]]\n_G.__AERO_GATEWAY_TOKEN = "${gatewayToken}";\n${rawLoaderLua}`;
            finalLoaderPayload = wrapPolymorphicLuau(loaderWithToken);
          }
        } else {
          const loaderWithToken = `--[[ AERO GATEWAY AUTHORIZED PAYLOAD ]]\n_G.__AERO_GATEWAY_TOKEN = "${gatewayToken}";\n${rawLoaderLua}`;
          finalLoaderPayload = wrapPolymorphicLuau(loaderWithToken);
        }
      } catch {
        const loaderWithToken = `--[[ AERO GATEWAY AUTHORIZED PAYLOAD ]]\n_G.__AERO_GATEWAY_TOKEN = "${gatewayToken}";\n${rawLoaderLua}`;
        finalLoaderPayload = wrapPolymorphicLuau(loaderWithToken);
      }
    }

    return NextResponse.json({
      success: true,
      gateway_token: gatewayToken,
      loader_payload: finalLoaderPayload,
    });
  } catch (err: unknown) {
    const msg = publicError(err, "Error evaluating probe");
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
