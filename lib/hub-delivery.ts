// lib/hub-delivery.ts
// Builds, obfuscates and caches the in-game hub UI. Shared by the hub entry route
// (/api/hub/[slug], freeroam path) and the auth verify route (gated path) so both serve
// the exact same obfuscated carousel. Mirrors the stage0/stage1 VM cache pattern used by
// the loader/probe routes.

import { dbService, type HubRecord, type ScriptRecord } from "./store";
import { generateHubUI } from "./hub-ui-generator";
import { obfuscateLuauVM, verifyLuauBytecode } from "./obfuscator";
import { wrapPolymorphicLuau } from "./polymorphic";

const hubUiVmCache = new Map<string, { payload: string; cachedAt: number }>();
const HUB_UI_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

/**
 * Returns the obfuscated hub UI Lua for a hub. Fetches the hub's member scripts, generates
 * the carousel, VM-obfuscates it (falling back to the polymorphic wrapper if the compiler
 * is unavailable, e.g. on a non-Windows deploy) and caches the result per hub + loader config.
 */
export async function getObfuscatedHubUI(baseUrl: string, hub: HubRecord): Promise<string> {
  const cacheKey = `${baseUrl}:${hub.slug}:${hub.loader_config_id || "default"}:${hub.updated_at}`;
  const cached = hubUiVmCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < HUB_UI_CACHE_TTL_MS) {
    return cached.payload;
  }

  const scripts: ScriptRecord[] = await dbService.getHubScripts(hub.id);
  const raw = generateHubUI(baseUrl, hub, scripts);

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
