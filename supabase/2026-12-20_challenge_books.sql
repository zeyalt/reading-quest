-- Challenge books and points for pages read (2026-12-20)
--
-- Run once in the Supabase SQL editor. Additive, except that it widens the
-- allowed values of points_transactions.kind to include 'pages'.
--
--  book_challenges        — which books a parent has tagged as a challenge for a
--                           reader. Per reader, because a book can be hard for
--                           one child and easy for another.
--  family_settings        — page_points_base / page_points_challenge are the
--                           points paid for every 10 pages of a book (1 and 2,
--                           i.e. 1 point per 10 pages, 1 per 5 on challenge
--                           books). Pages only count from page_points_start.
--  points_transactions    — a new 'pages' kind. One row per 10-page block of a
--                           book, keyed 'pages:<book id>:<block>', so a block is
--                           never paid twice however pages are re-logged.

alter table public.family_settings add column if not exists page_points_base      int4 not null default 1 check (page_points_base >= 0);
alter table public.family_settings add column if not exists page_points_challenge int4 not null default 2 check (page_points_challenge >= 0);
alter table public.family_settings add column if not exists page_points_start     date not null default '2026-12-20';

create table if not exists public.book_challenges (
  user_id     uuid        not null references public.users (id) on delete cascade,
  book_id     uuid        not null references public.books (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, book_id)
);

alter table public.book_challenges enable row level security;

alter table public.points_transactions drop constraint if exists points_transactions_kind_check;
alter table public.points_transactions
  add constraint points_transactions_kind_check
  check (kind in ('streak', 'book', 'redeem', 'adjust', 'pages'));
