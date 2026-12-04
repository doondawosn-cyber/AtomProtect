-- =====================================================================================
-- 005_workink_links.sql — run AFTER 001–004, in the Supabase SQL Editor. Safe to re-run.
--
-- Ties each Work.ink checkpoint to ONE Work.ink link. Work.ink tells us which link a completion
-- token came from (info.linkId); until now any valid token from any of your links completed any
-- Work.ink step, so a player could redo the easiest link to pass every Work.ink step.
--
-- workink_link_id is filled in automatically by the first verified completion of that step (or
-- set / cleared by hand in Dashboard > Checkpoints). After that, only tokens from that link count.
-- Until this migration runs, the site keeps working and simply skips the link check.
-- =====================================================================================

begin;

alter table public.checkpoints
  add column if not exists workink_link_id bigint;

commit;
