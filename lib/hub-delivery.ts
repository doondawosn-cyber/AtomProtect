// lib/hub-delivery.ts
// Builds, obfuscates and caches the in-game hub UI. Shared by the hub entry route
// (/api/hub/[slug], freeroam path) and the auth verify route (gated path) so both serve
// the exact same obfuscated carousel. Mirrors the stage0/stage1 VM cache pattern used by
// the loader/probe routes.

import { createHash } from "crypto";
import { dbService, type HubRecord, type ScriptRecord } from "./store";
import { generateHubUI } from "./hub-ui-generator";
import { bundleModules, obfuscateLuauVM, verifyLuauBytecode } from "./obfuscator";
import { wrapPolymorphicLuau } from "./polymorphic";

/**
 * Fetch (or build + cache) a hub member script's self-contained, obfuscated payload. Used by
 * the per-card /launch route and by verify when a key is checked for a single hub script.
 * Hub scripts are bundled self-contained: the loader's module-streaming route refuses hub
 * members, so dynamic streaming would never resolve.
 */
export async function getHubScriptPayload(script: ScriptRecord): Promise<string | null> {
  let payload = await dbService.getProtectedPayload(script.slug);
  if (payload) return payload;
  const modules = script.modules || {};
  if (Object.keys(modules).length === 0) return null;
  const entry = script.entry_file || "main.lua";
  const bundled =
    Object.keys(modules).length === 1
      ? modules[entry] || Object.values(modules)[0]
      : bundleModules({ entryFile: entry, files: modules });
  try {
    const vm = await obfuscateLuauVM(bundled, { preset: (script.vm_preset as any) || "balanced" });
    payload = vm.ok && verifyLuauBytecode(vm.output).ok ? vm.output : wrapPolymorphicLuau(bundled);
  } catch {
    payload = wrapPolymorphicLuau(bundled);
  }
  dbService.saveProtectedPayload(script.slug, payload).catch(() => {});
  return payload;
}

const hubUiVmCache = new Map<string, { payload: string; cachedAt: number }>();
const HUB_UI_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

/**
 * Returns the obfuscated hub UI Lua for a hub. Fetches the hub's member scripts, generates
 * the carousel, VM-obfuscates it (falling back to the polymorphic wrapper if the compiler
 * is unavailable, e.g. on a non-Windows deploy) and caches the result per hub + loader config.
 */
export async function getObfuscatedHubUI(baseUrl: string, hub: HubRecord): Promise<string> {
  // Generating the carousel Lua is cheap; obfuscating it is the slow part. Keying the cache on
  // a hash of the generated source means any member change (maintenance on/off, screenshots,
  // order, key requirement) yields a new key on every server instance, so no instance keeps
  // serving a stale carousel after an edit made through another one.
  const scripts: ScriptRecord[] = await dbService.getHubScripts(hub.id);
  const raw = generateHubUI(baseUrl, hub, scripts);
  const digest = createHash("sha256").update(raw).digest("hex").slice(0, 16);
  const cacheKey = `${baseUrl}:${hub.slug}:${hub.loader_config_id || "default"}:${digest}`;
  const cached = hubUiVmCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < HUB_UI_CACHE_TTL_MS) {
    return cached.payload;
  }
  // Older variants for this hub + base URL are dead now; drop them so the map doesn't grow per
  // edit. (Scoped to the base URL so www/apex hosts don't evict each other.)
  const prefix = `${baseUrl}:${hub.slug}:`;
  for (const key of hubUiVmCache.keys()) {
    if (key.startsWith(prefix)) hubUiVmCache.delete(key);
  }

  let payload: string;
  try {
    const vm = await obfuscateLuauVM(raw, { preset: "balanced" });
    if (vm.ok && verifyLuauBytecode(vm.output).ok) {
      payload = vm.output;
    } else {
      payload = wrapPolymorphicLuau(raw);
    }
  } catch {
    payload = wrapPolymorphicLuau(raw);
  }

  hubUiVmCache.set(cacheKey, { payload, cachedAt: Date.now() });
  return payload;
}

/** Drops any cached hub UI for a slug (call after a hub or its scripts change). */
export function invalidateHubUiCache(slug?: string): void {
  if (!slug) {
    hubUiVmCache.clear();
    return;
  }
  for (const key of hubUiVmCache.keys()) {
    if (key.includes(`:${slug}:`)) hubUiVmCache.delete(key);
  }
}
