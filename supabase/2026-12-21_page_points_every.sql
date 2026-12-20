-- How many pages earn a challenge-book point (2026-12-21)
--
-- Run once in the Supabase SQL editor. Additive only.
--
-- Challenge books pay page_points_challenge points for every page_points_every
-- pages read after tagging. The parent sets both in the Parent Area. The
-- default is 1 point for every 5 pages.

alter table public.family_settings
  add column if not exists page_points_every int4 not null default 5 check (page_points_every > 0);

update public.family_settings set page_points_challenge = 1 where id = 1;
