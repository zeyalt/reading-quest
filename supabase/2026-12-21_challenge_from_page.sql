-- Challenge books: remember the page a book was at when it was tagged (2026-12-21)
--
-- Run once in the Supabase SQL editor. Additive only.
--
-- Page points are paid only on books a parent has tagged as a challenge, and only
-- for pages read after the tag. from_page is the reader's page when it was
-- tagged (0 for a new book), so every 10 pages beyond it earns the challenge
-- rate, and pages read before tagging earn nothing.

alter table public.book_challenges
  add column if not exists from_page int4 not null default 0 check (from_page >= 0);
