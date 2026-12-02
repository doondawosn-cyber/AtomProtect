-- =====================================================================================
-- 004_hubs.sql — run AFTER 001_schema.sql (and 002/003), in the Supabase SQL Editor.
-- Safe to re-run (idempotent). Adds: Hubs (containers holding many scripts, each bound to
-- a Roblox game), fronted by an in-game carousel. A hub member script has NO standalone
-- public loadstring — the hub UI is the only way in.
-- Same security model as 001/002/003: RLS on, zero policies, anon/authenticated get nothing,
-- triggers/functions owned by the service role.
-- =====================================================================================

begin;

-- ---------------------------------------------------------------------------------
-- Hubs: one container, one shared key, one in-game carousel.
-- ---------------------------------------------------------------------------------
create table if not exists public.hubs (
  id                uuid primary key default gen_random_uuid(),
  slug              text unique not null check (slug ~ '^[a-z0-9_-]{1,64}$'),
  name              text not null check (char_length(name) between 1 and 120),
  freeroam          boolean not null default false,
  loader_config_id  uuid references public.loader_configs(id) on delete set null,
  -- carousel theme (brand text + accent); sensible Nyx-glass defaults
  brand_name        text not null default 'AtomWare',
  brand_tag         text not null default 'HUB',
  accent_a          text not null default '#a970ff',
  accent_b          text not null default '#7c5cff',
  intro_enabled     boolean not null default true,
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

drop trigger if exists hubs_set_updated_at on public.hubs;
create trigger hubs_set_updated_at before update on public.hubs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------------
-- Hub membership + game binding, added to scripts.
-- A script with hub_id set is hub-only: the standalone /api/loader/<slug> route refuses it.
-- ---------------------------------------------------------------------------------
alter table public.scripts
  add column if not exists hub_id uuid references public.hubs(id) on delete cascade,
  add column if not exists hub_order integer not null default 0,
  add column if not exists game_name text,
  add column if not exists place_ids bigint[] not null default '{}',
  add column if not exists lobby_place_ids bigint[] not null default '{}',
  add column if not exists universe_id bigint,
  add column if not exists game_media jsonb not null default '[]'::jsonb,  -- ordered asset ids
  add column if not exists match_only boolean not null default false,
  add column if not exists freeroam_override text not null default 'inherit';

do $$ begin
  alter table public.scripts add constraint scripts_freeroam_override_chk
    check (freeroam_override in ('inherit','free','gated'));
exception when duplicate_object then null; end $$;

create index if not exists scripts_hub_idx
  on public.scripts (hub_id, hub_order) where hub_id is not null;

-- ---------------------------------------------------------------------------------
-- Lockdown (re-applied so the new table gets the same treatment)
-- ---------------------------------------------------------------------------------
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

commit;
