// lib/ip-intel.ts
// ISP / VPN / datacenter lookup for a visitor IP, always over HTTPS.
//
// This used to call http://ip-api.com in plain HTTP (the free tier has no TLS), which sent every
// visitor IP across the internet unencrypted and let anyone on the path forge "not a VPN" answers.
// Providers, in order:
//   1. ip-api.com Pro over HTTPS, when IPAPI_PRO_KEY is set (paid, highest limits).
//   2. ipapi.is over HTTPS (free tier, no key needed; IPAPI_IS_KEY raises the limit).
// Results are cached in memory for a few hours so one visitor doesn't cost a lookup per request.
// Every failure "fails open" (returns null), so an outage never blocks real players.

export interface IpIntel {
  isp: string;
  /** VPN, proxy or Tor exit. */
  proxy: boolean;
  /** Hosting / datacenter range (cloud servers, most commercial VPNs). */
  hosting: boolean;
}

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX = 5000;
const TIMEOUT_MS = 2000;
const cache = new Map<string, { at: number; value: IpIntel | null }>();

/** Loopback, private, link-local and CGNAT ranges never get looked up. */
export function isPrivateIp(ip: string): boolean {
  const v = (ip || "").trim().toLowerCase();
  if (!v || v === "::1" || v === "localhost" || v.startsWith("127.")) return true;
  if (v.startsWith("10.") || v.startsWith("192.168.") || v.startsWith("169.254.")) return true;
  const m172 = /^172\.(\d+)\./.exec(v);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return true;
  const m100 = /^100\.(\d+)\./.exec(v);
  if (m100 && Number(m100[1]) >= 64 && Number(m100[1]) <= 127) return true;
  if (v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80")) return true;
  return false;
}

/** Only plain IPv4 / IPv6 strings are ever put into a provider URL. */
function isLookupableIp(ip: string): boolean {
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(ip) || /^[0-9a-f:]{2,45}$/i.test(ip);
}

async function getJson(url: string): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
      headers: { Accept: "application/json", "User-Agent": "AtomProtect/1.0" },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchIntel(ip: string): Promise<IpIntel | null> {
  const proKey = process.env.IPAPI_PRO_KEY;
  if (proKey) {
    const d = await getJson(
      `https://pro.ip-api.com/json/${encodeURIComponent(ip)}?key=${encodeURIComponent(proKey)}&fields=status,isp,org,proxy,hosting`
    );
    if (d && d.status === "success") {
      return { isp: String(d.isp || d.org || ""), proxy: d.proxy === true, hosting: d.hosting === true };
    }
  }

  const isKey = process.env.IPAPI_IS_KEY;
  const d = await getJson(
    `https://api.ipapi.is/?q=${encodeURIComponent(ip)}${isKey ? `&key=${encodeURIComponent(isKey)}` : ""}`
  );
  if (d && typeof d === "object" && !d.error) {
    return {
      isp: String(d.company?.name || d.asn?.org || ""),
      proxy: d.is_proxy === true || d.is_vpn === true || d.is_tor === true,
      hosting: d.is_datacenter === true,
    };
  }
  return null;
}

/** Looks up an IP (cached). Returns null for private IPs or when every provider is unavailable. */
export async function lookupIpIntel(ip: string): Promise<IpIntel | null> {
  const key = (ip || "").trim();
  if (!key || isPrivateIp(key) || !isLookupableIp(key)) return null;

  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

  const value = await fetchIntel(key);
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, { at: Date.now(), value });
  return value;
}
