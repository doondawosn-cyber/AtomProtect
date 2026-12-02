// app/api/hub/[slug]/route.ts
// The hub loadstring entry point:
//   loadstring(game:HttpGet(".../api/hub/<slug>"))()
// Plain GET       -> the obfuscated hub carousel, keyless (no script code inside it).
// ?auth=1&script= -> Stage-0 pre-flight for ONE member script: probe -> branded auth GUI ->
//                    verify, which delivers only that script's payload (keys are per game).
// hub.freeroam now only sets whether member scripts default to keyless ('inherit').
import { NextRequest, NextResponse } from "next/server";
import { dbService } from "@/lib/store";
import { getClientIp } from "@/lib/ip";
import { getObfuscatedHubUI } from "@/lib/hub-delivery";
import { wrapPolymorphicLuau } from "@/lib/polymorphic";
import { obfuscateLuauVM, verifyLuauBytecode } from "@/lib/obfuscator";

export const dynamic = "force-dynamic";

const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const stage0VmCache = new Map<string, { payload: string; cachedAt: number }>();
const STAGE0_CACHE_TTL_MS = 60 * 60 * 1000;

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  if (rateLimitMap.size > 5000) rateLimitMap.forEach((v, k) => { if (now > v.resetAt) rateLimitMap.delete(k); });
  const rec = rateLimitMap.get(ip);
  if (!rec || now > rec.resetAt) { rateLimitMap.set(ip, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS }); return true; }
  if (rec.count >= RATE_LIMIT_MAX) return false;
  rec.count += 1;
  return true;
}

function isMaliciousScraper(ua: string): boolean {
  const l = ua.toLowerCase();
  return ["python-requests", "aiohttp", "scrapy", "wget", "go-http-client", "postmanruntime", "insomnia"]
    .some((s) => l.includes(s));
}

function isBrowserRequest(req: NextRequest): boolean {
  const ua = (req.headers.get("user-agent") || "").toLowerCase();
  const knownExecutor = ["roblox", "synapse", "fluxus", "krnl", "delta", "codex", "solara", "wave", "celery",
    "swift", "xeno", "arceus", "macsploit", "wininet", "luasocket", "httpclient", "curl"].some((s) => ua.includes(s));
  if (knownExecutor) return false;
  const secFetchMode = req.headers.get("sec-fetch-mode") || "";
  const secFetchDest = req.headers.get("sec-fetch-dest") || "";
  if (secFetchMode === "navigate" || secFetchDest === "document") return true;
  if (req.headers.get("sec-ch-ua")) return true;
  const accept = req.headers.get("accept") || "";
  const browserUA = ["mozilla", "chrome", "safari", "edge", "firefox"].some((s) => ua.includes(s));
  return browserUA && (accept.includes("text/html") || accept.includes("application/xhtml"));
}

function renderHubPage(name: string): string {
  const safe = name.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c] as string));
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Protected Hub</title>
<style>body{background:#0b0712;color:#eee;font-family:system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center;padding:2rem}
.box{max-width:420px}.a{color:#a970ff}h1{font-size:1.4rem;margin-bottom:.6rem}p{color:#9ca3af;line-height:1.5}</style></head>
<body><div class="box"><h1><span class="a">${safe}</span></h1><p>This is a protected AtomProtect hub. It can only be launched from inside a supported Roblox game through an executor.</p></div></body></html>`;
}

const NOT_FOUND = `-- Error: Hub not found.\ngame.Players.LocalPlayer:Kick("[AERO AUTH] Invalid Hub URL")`;

export async function GET(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9_-]{1,64}$/i.test(slug)) {
    return new NextResponse(`-- Error: Invalid hub slug.`, {
      status: 400,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  const clientIp = getClientIp(req);
  if (!checkRateLimit(clientIp)) {
    return new NextResponse(
      `-- Error: Rate limit exceeded.\ngame.Players.LocalPlayer:Kick("[AERO AUTH] Rate Limit Exceeded. Try again in 60s.")`,
      { status: 429, headers: { "Content-Type": "text/plain; charset=utf-8", "Retry-After": "60", "Cache-Control": "no-store, max-age=0" } }
    );
  }

  const hub = await dbService.getHubBySlug(slug.toLowerCase());
  const userAgent = req.headers.get("user-agent") || "";

  if (isMaliciousScraper(userAgent) || isBrowserRequest(req)) {
    return new NextResponse(renderHubPage(hub ? hub.name : slug), {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store, max-age=0" },
    });
  }

  if (!hub || hub.is_active === false) {
    return new NextResponse(NOT_FOUND, { status: 404, headers: { "Content-Type": "text/plain" } });
  }

  const protocol = req.headers.get("x-forwarded-proto") || "http";
  const host = req.headers.get("host") || "localhost:3000";
  const baseUrl = `${protocol}://${host}`;

  const secureHeaders = {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0, proxy-revalidate",
    "Pragma": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow, noarchive, nosnippet",
    "X-Frame-Options": "DENY",
  };

  // The hub carousel itself is always keyless: it carries only names, game bindings and
  // screenshots, never script code. Keys are per game. When the player taps a gated card the
  // carousel loads `?auth=1&script=<member slug>`, which runs the key check for THAT script
  // only (Stage-0 probe -> branded auth GUI -> verify), and verify then delivers only that
  // script's obfuscated payload. Keys are remembered per game by the auth GUI.
  const url = new URL(req.url);
  const forceAuth = url.searchParams.get("auth") === "1";
  if (!forceAuth) {
    const payload = await getObfuscatedHubUI(baseUrl, hub);
    return new NextResponse(payload, { status: 200, headers: secureHeaders });
  }

  const memberParam = (url.searchParams.get("script") || "").trim().toLowerCase();
  if (!/^[a-z0-9_-]{1,64}$/.test(memberParam)) {
    return new NextResponse(`-- Error: script required.`, { status: 400, headers: secureHeaders });
  }
  const member = await dbService.getScriptMetaBySlug(memberParam);
  // CROSS-HUB GUARD: only this hub's own active members can be authed through it.
  if (!member || member.hub_id !== hub.id || member.is_active === false) {
    return new NextResponse(NOT_FOUND, { status: 404, headers: { "Content-Type": "text/plain" } });
  }
  const authSlug = member.slug.toLowerCase();

  // Stage-0 pre-flight → /api/auth/probe?slug=<member> → branded auth GUI → verify → that script.
  const stage0Stub = `--[=[ AtomProtect Hub - Stage 0 Pre-Flight Guard ]=]
local HttpService = game:GetService("HttpService")
local BASE_URL = "${baseUrl}"
local HUB_SLUG = "${authSlug}"

local function executePreFlight()
    local getReq = nil
    if type(syn) == "table" and type(syn.request) == "function" then getReq = syn.request
    elseif type(http) == "table" and type(http.request) == "function" then getReq = http.request
    elseif type(http_request) == "function" then getReq = http_request
    elseif type(request) == "function" then getReq = request
    elseif type(fluxus) == "table" and type(fluxus.request) == "function" then getReq = fluxus.request end

    local challengeData = nil
    pcall(function()
        local raw = game:HttpGet(BASE_URL .. "/api/auth/probe?slug=" .. HUB_SLUG .. "&_t=" .. os.time())
        if type(raw) == "string" and #raw > 0 then challengeData = HttpService:JSONDecode(raw) end
    end)
    if type(challengeData) ~= "table" or not challengeData.session_id or not challengeData.challenges then return end

    local solutions = {}
    for _, ch in ipairs(challengeData.challenges) do
        if ch.type == "arithmetic" then
            local seed = tonumber(ch.seed) or 0
            local rounds = tonumber(ch.rounds) or 1
            local acc = bit32.bxor(seed, 0x5F3759DF)
            for i = 1, rounds do
                acc = bit32.bxor(bit32.band(acc * 31, 0xFFFFFFFF), bit32.band(i * 17, 0xFFFFFFFF))
            end
            solutions.arithmetic = acc % 1000003
        end
    end

    local payload = HttpService:JSONEncode({
        session_id = challengeData.session_id,
        slug = HUB_SLUG,
        hwid = (type(gethwid) == "function" and tostring(gethwid())) or "",
        solutions = solutions,
        tamper_flags = {},
    })

    local respBody = nil
    if type(getReq) == "function" then
        pcall(function()
            local res = getReq({ Url = BASE_URL .. "/api/auth/probe", Method = "POST",
                Headers = { ["Content-Type"] = "application/json" }, Body = payload })
            if type(res) == "table" and (res.StatusCode == 200 or res.Status == 200) then respBody = res.Body end
        end)
    end
    if not respBody then
        pcall(function() respBody = game:HttpPost(BASE_URL .. "/api/auth/probe", payload, "application/json") end)
    end
    if not respBody or type(respBody) ~= "string" then return end

    local verified = nil
    pcall(function() verified = HttpService:JSONDecode(respBody) end)
    if type(verified) == "table" and verified.success and verified.loader_payload then
        if verified.gateway_token then pcall(function() _G.__AERO_GATEWAY_TOKEN = verified.gateway_token end) end
        local fn = nil
        pcall(function() if type(loadstring) == "function" then fn = loadstring(verified.loader_payload) end end)
        if type(fn) == "function" then
            if type(task) == "table" and type(task.spawn) == "function" then task.spawn(fn) else coroutine.wrap(fn)() end
        end
    end
end

pcall(function()
    if type(task) == "table" and type(task.spawn) == "function" then
        task.spawn(function() pcall(executePreFlight) end)
    else
        pcall(executePreFlight)
    end
end)
`;

  const cacheKey = `${baseUrl}:${slug.toLowerCase()}:${authSlug}`;
  const cached = stage0VmCache.get(cacheKey);
  let finalPayload: string;
  if (cached && Date.now() - cached.cachedAt < STAGE0_CACHE_TTL_MS) {
    finalPayload = cached.payload;
  } else {
    try {
      const vm = await obfuscateLuauVM(stage0Stub, { preset: "balanced" });
      if (vm.ok && verifyLuauBytecode(vm.output).ok) {
        finalPayload = vm.output;
        stage0VmCache.set(cacheKey, { payload: finalPayload, cachedAt: Date.now() });
      } else {
        finalPayload = wrapPolymorphicLuau(stage0Stub);
      }
    } catch {
      finalPayload = wrapPolymorphicLuau(stage0Stub);
    }
  }

  return new NextResponse(finalPayload, { status: 200, headers: secureHeaders });
}
