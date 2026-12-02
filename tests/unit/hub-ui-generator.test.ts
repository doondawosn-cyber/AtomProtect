// tests/unit/hub-ui-generator.test.ts
// Verifies lib/hub-ui-generator.ts emits syntactically valid Luau, interpolates brand/game
// text safely (no quote-injection), and lists exactly the hub's member scripts.
import { describe, it, expect } from "vitest";
import { generateHubUI } from "@/lib/hub-ui-generator";
import { verifyLuauBytecode } from "@/lib/obfuscator";
import type { HubRecord, ScriptRecord } from "@/lib/store";

const hub: HubRecord = {
  id: "11111111-1111-1111-1111-111111111111",
  slug: "demo-hub",
  name: "Demo Hub",
  freeroam: false,
  loader_config_id: null,
  brand_name: 'Atom"Ware',          // embedded quote -> must be escaped
  brand_tag: "HUB",
  accent_a: "#a970ff",
  accent_b: "#7c5cff",
  intro_enabled: true,
  is_active: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
};

function mkScript(over: Partial<ScriptRecord>): ScriptRecord {
  return {
    id: over.id || "00000000-0000-0000-0000-000000000000",
    name: over.name || "Script",
    slug: over.slug || "script",
    entry_file: "main.lua",
    modules: {},
    watermark_text: "AtomProtect",
    show_watermark: true,
    is_active: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...over,
  } as ScriptRecord;
}

const scripts: ScriptRecord[] = [
  mkScript({
    id: "aaaaaaaa-0000-0000-0000-000000000001",
    name: "Aero Suite",
    slug: "aero",
    hub_id: hub.id,
    game_name: 'Aero [Zombies]"); os.exit(--',  // injection attempt in game name
    place_ids: [75205943460003],
    universe_id: 10267032952,
    game_media: [135453935189293, 113677422667652],
    freeroam_override: "inherit",
  }),
  mkScript({
    id: "bbbbbbbb-0000-0000-0000-000000000002",
    name: "Rivals",
    slug: "rivals",
    hub_id: hub.id,
    game_name: "Rivals",
    place_ids: [17625359962, 117398147513099],
    lobby_place_ids: [111],
    game_media: [84010530912521],
    freeroam_override: "free",
  }),
];

describe("generateHubUI", () => {
  it("emits valid Luau that the compiler accepts", () => {
    const lua = generateHubUI("https://example.com", hub, scripts);
    const res = verifyLuauBytecode(lua);
    expect(res.ok, res.error || "luau-compile rejected the generated hub UI").toBe(true);
  });

  it("lists exactly the member scripts, by id", () => {
    const lua = generateHubUI("https://example.com", hub, scripts);
    for (const s of scripts) {
      expect(lua).toContain(`id = "${s.id}"`);
    }
    // One SCRIPTS entry per member.
    const entryCount = (lua.match(/id = "[0-9a-f-]{36}"/g) || []).length;
    expect(entryCount).toBe(scripts.length);
  });

  it("escapes quote-injection in brand and game text (no raw break-out)", () => {
    const lua = generateHubUI("https://example.com", hub, scripts);
    // Every embedded double-quote in interpolated text must be backslash-escaped, so the
    // hostile value can never close its Lua string literal and inject code.
    expect(lua).not.toMatch(/[^\\]"\); os\.exit\(/);
    // The dangerous game name is present only in escaped form (\" not ").
    expect(lua).toContain('game = "Aero [Zombies]\\"); os.exit(--"');
    expect(lua).toContain('BRAND, BRAND2 = "Atom\\"Ware", "HUB"');
    // Still compiles with the hostile input (covered by the first test too).
    expect(verifyLuauBytecode(lua).ok).toBe(true);
  });

  it("keys are per game: gated cards auth by their own slug, no inherited hub session", () => {
    const lua = generateHubUI("https://example.com", hub, scripts);
    for (const s of scripts) expect(lua).toContain(`slug = "${s.slug}"`);
    // The key check targets the tapped script, not the whole hub.
    expect(lua).toContain('"?auth=1&script=" .. c.entry.slug');
    // The carousel never picks up a session/key left in getgenv() by an earlier run.
    expect(lua).toContain('local SESSION, KEY = "", ""');
    expect(lua).not.toContain("__ATOM_PENDING");
    // Gated (hub not freeroam, override inherit) vs free override.
    expect(lua).toMatch(/slug = "aero"[^\n]*free = false/);
    expect(lua).toMatch(/slug = "rivals"[^\n]*free = true/);
  });

  it("flags maintenance cards (greyed out, can't launch) and escapes the message", () => {
    const withMaint = scripts.map((s) =>
      s.slug === "rivals"
        ? { ...s, is_maintenance: true, maintenance_message: 'Patching "Rivals"; back soon' }
        : s
    );
    const lua = generateHubUI("https://example.com", hub, withMaint);
    // Only the maintenance script carries the flag, with its message safely quoted.
    expect(lua).toMatch(/slug = "rivals"[^\n]*maint = true[^\n]*maintMsg = "Patching \\"Rivals\\"; back soon"/);
    expect(lua).not.toMatch(/slug = "aero"[^\n]*maint = true/);
    // The card is greyed out, badged, and launching is refused before any auth/launch request.
    expect(lua).toContain('Text = "MAINTENANCE"');
    expect(lua).toContain("c.imgA.ImageColor3 = rgb(150, 150, 150)");
    expect(lua).toMatch(/if c\.maint or not c\.ok then/);
    expect(verifyLuauBytecode(lua).ok).toBe(true);
    // No maintenance anywhere -> no flag emitted.
    expect(generateHubUI("https://example.com", hub, scripts)).not.toContain("maint = true");
  });

  it("gates the intro splash on hub.intro_enabled", () => {
    const withIntro = generateHubUI("https://example.com", hub, scripts);
    expect(withIntro).toContain("local intro = true");
    const noIntro = generateHubUI("https://example.com", { ...hub, intro_enabled: false }, scripts);
    expect(noIntro).toContain("local intro = false");
  });
});
