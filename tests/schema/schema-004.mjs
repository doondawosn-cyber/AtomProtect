// Real-Postgres (PGlite) checks for migration/004_hubs.sql. Run: npm run test:schema
import { PGlite } from "@electric-sql/pglite";
import fs from "fs";

const s1 = new URL("../../migration/001_schema.sql", import.meta.url);
const s2 = new URL("../../migration/002_features.sql", import.meta.url);
const s3 = new URL("../../migration/003_changelogs.sql", import.meta.url);
const s4 = new URL("../../migration/004_hubs.sql", import.meta.url);
const strip = (s) =>
  s.replace(/create extension if not exists pgcrypto;/i, "")
   .replace(/create extension if not exists pg_stat_statements with schema extensions;/i, "");

const db = new PGlite();
const out = [];
const check = (n, ok, x = "") => out.push(`${ok ? "PASS" : "FAIL"}  ${n}${x ? "  -> " + x : ""}`);
async function expectError(n, q, re) {
  try { await db.exec(q); check(n, false, "no error"); }
  catch (e) { check(n, re ? re.test(e.message) : true, e.message.split("\n")[0]); }
}

await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema if not exists extensions;
  create schema storage; create table storage.buckets (id text primary key, name text, public boolean);`);
await db.exec(strip(fs.readFileSync(s1, "utf8")));
await db.exec(fs.readFileSync(s2, "utf8"));
await db.exec(fs.readFileSync(s3, "utf8"));

try { await db.exec(fs.readFileSync(s4, "utf8")); check("004 applies on top of 001/002/003", true); }
catch (e) { check("004 applies on top of 001/002/003", false, e.message); console.log(out.join("\n")); process.exit(1); }
try { await db.exec(fs.readFileSync(s4, "utf8")); check("004 is idempotent (second run)", true); }
catch (e) { check("004 is idempotent (second run)", false, e.message); }

await db.exec(`set role service_role;`);

// hubs table + defaults
const hub = (await db.query(
  `insert into public.hubs (slug, name) values ('demo-hub','Demo Hub') returning id, freeroam, brand_name, brand_tag, accent_a, intro_enabled, is_active`
)).rows[0];
check("hub inserts with sensible defaults",
  hub.freeroam === false && hub.brand_name === "AtomWare" && hub.brand_tag === "HUB" && hub.intro_enabled === true && hub.is_active === true,
  JSON.stringify(hub));
await expectError("hub slug format enforced", `insert into public.hubs (slug, name) values ('Bad Slug!','x')`, /check/i);
await expectError("hub slug is unique", `insert into public.hubs (slug, name) values ('demo-hub','dup')`, /duplicate|unique/i);

// scripts gain the hub columns
const sc = (await db.query(
  `insert into public.scripts (name, slug, hub_id, hub_order, game_name, place_ids, lobby_place_ids, universe_id, game_media, match_only, freeroam_override)
   values ('Aero','aero',$1, 2, 'Aero Game', '{123,456}', '{789}', 99887766, '[135,246]'::jsonb, true, 'free')
   returning hub_id, hub_order, place_ids, lobby_place_ids, universe_id, game_media, match_only, freeroam_override`,
  [hub.id]
)).rows[0];
check("script stores hub membership + game binding",
  sc.hub_id === hub.id && sc.hub_order === 2 && Array.isArray(sc.place_ids) && sc.place_ids.length === 2 &&
  Number(sc.universe_id) === 99887766 && sc.match_only === true && sc.freeroam_override === "free",
  JSON.stringify(sc));

// a non-hub script keeps the safe defaults
const plain = (await db.query(
  `insert into public.scripts (name, slug) values ('Standalone','standalone') returning hub_id, hub_order, freeroam_override, place_ids`
)).rows[0];
check("non-hub script defaults are safe",
  plain.hub_id === null && plain.hub_order === 0 && plain.freeroam_override === "inherit" && Array.isArray(plain.place_ids) && plain.place_ids.length === 0,
  JSON.stringify(plain));

// freeroam_override CHECK rejects a bad value
await expectError("freeroam_override CHECK rejects bad value",
  `insert into public.scripts (name, slug, freeroam_override) values ('Bad','bad','sometimes')`, /check/i);

// FK cascade: deleting the hub removes its member scripts, leaves standalone scripts
await db.query(`delete from public.hubs where id=$1`, [hub.id]);
const memberGone = (await db.query(`select count(*)::int n from public.scripts where slug='aero'`)).rows[0].n;
const standaloneKept = (await db.query(`select count(*)::int n from public.scripts where slug='standalone'`)).rows[0].n;
check("hub delete cascades to member scripts", memberGone === 0, String(memberGone));
check("hub delete leaves standalone scripts untouched", standaloneKept === 1, String(standaloneKept));

// updated_at trigger fires on hubs
const h2 = (await db.query(`insert into public.hubs (slug, name) values ('t2','T2') returning id, updated_at`)).rows[0];
await new Promise((r) => setTimeout(r, 10));
await db.query(`update public.hubs set name='T2b' where id=$1`, [h2.id]);
const h2b = (await db.query(`select updated_at from public.hubs where id=$1`, [h2.id])).rows[0];
check("hubs updated_at trigger bumps on update", new Date(h2b.updated_at) > new Date(h2.updated_at));

// lockdown: RLS on hubs, no anon access
await db.exec(`reset role; set role anon;`);
await expectError("anon cannot read hubs", `select * from public.hubs`, /permission denied/i);
await db.exec(`reset role;`);
const rls = (await db.query(
  `select relrowsecurity as on from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname='hubs'`
)).rows[0];
check("RLS enabled on hubs", rls.on === true);

console.log(out.join("\n"));
const failed = out.filter((x) => x.startsWith("FAIL")).length;
console.log(`\n${out.length - failed}/${out.length} checks passed`);
process.exit(failed ? 1 : 0);
