import type { SupabaseClient } from '@supabase/supabase-js'
import type { Book, FamilySettings, PointsKind, PointsTransaction, ReadingLog, User } from './types'
import { pagesByDate } from './utils'
import { selectAll } from './paged'

export interface EarnedEvent {
  ref_key: string
  amount: number
  kind: PointsKind
  description: string
}

type Rules = Pick<
  FamilySettings,
  'streak_cap' | 'book_points_main' | 'book_points_second' | 'points_start_date'
>

function nextDay(date: string): string {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

function shortDate(date: string): string {
  return new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

// Every automatic award a reader has earned, derived purely from their logs.
// Deterministic and keyed by ref_key, so the caller can insert-if-missing and
// re-running never double-pays.
//
// Streak: day n of an unbroken run earns n points (capped at streak_cap if
// set). A day counts when pages moved forward. Runs that started before
// points_start_date keep their length, but only days on/after it pay out.
//
// Book: finishing a book pays book_points_second if it is in the reader's
// second language, otherwise book_points_main.
export function computeEarnedEvents(
  logs: ReadingLog[],
  books: Book[],
  user: Pick<User, 'second_language'>,
  rules: Rules,
): EarnedEvent[] {
  const events: EarnedEvent[] = []
  const start = rules.points_start_date

  // ---- Streaks
  const pages = pagesByDate(logs)
  const qualifying = [...pages.entries()]
    .filter(([, n]) => n > 0)
    .map(([date]) => date)
    .sort()

  let run = 0
  let prev: string | null = null
  for (const date of qualifying) {
    run = prev !== null && nextDay(prev) === date ? run + 1 : 1
    prev = date
    if (date < start) continue
    events.push({
      ref_key: `streak:${date}`,
      amount: rules.streak_cap ? Math.min(run, rules.streak_cap) : run,
      kind: 'streak',
      description: `Day ${run} streak 🔥 (${shortDate(date)})`,
    })
  }

  // ---- Finished books
  for (const book of books) {
    if (book.total_pages <= 0) continue
    const finish = logs
      .filter((l) => l.book_id === book.id && l.current_page >= book.total_pages)
      .sort((a, b) => a.date.localeCompare(b.date))[0]
    if (!finish || finish.date < start) continue
    const second = !!user.second_language && book.language === user.second_language
    events.push({
      ref_key: `book:${book.id}`,
      amount: second ? rules.book_points_second : rules.book_points_main,
      kind: 'book',
      description: `Finished “${book.title}”${second ? ` (${book.language} · 2nd language)` : ''}`,
    })
  }

  return events.filter((e) => e.amount > 0)
}

// Paid streak days that now count as a later day of the run, because an earlier
// day was logged late. Only days on/after `fromDate` (the log that changed) are
// considered, and points are only ever raised, never taken back.
export function findRaises(
  events: EarnedEvent[],
  paid: Pick<PointsTransaction, 'id' | 'ref_key' | 'amount' | 'description'>[],
  fromDate: string,
) {
  const dayNo = (description: string) => Number(/^Day (\d+) streak/.exec(description)?.[1] ?? NaN)
  const byKey = new Map(paid.map((t) => [t.ref_key, t]))
  return events.flatMap((e) => {
    const old = byKey.get(e.ref_key)
    if (e.kind !== 'streak' || !old || e.ref_key.slice('streak:'.length) < fromDate) return []
    if (!(dayNo(e.description) > dayNo(old.description)) || e.amount < old.amount) return []
    return [{ id: old.id, amount: e.amount, description: e.description, gained: e.amount - old.amount }]
  })
}

type PageRules = Pick<FamilySettings, 'page_points_challenge' | 'page_points_every' | 'page_points_start'>

// Points for pages read in challenge books, and only those: a parent tags a book
// as a challenge for a reader, and from the page the reader was on at that
// moment (`from`), every complete `page_points_every` pages earns
// `page_points_challenge` points. With 1 point per 5 pages, 23 pages is 4 points.
// A leftover stretch shorter than a full set pays nothing, and untagged books
// earn no page points, in any language.
//
// Each set is keyed by the book and the page it ends on, not by day, so logging a
// day late, fixing a page number, or re-reading can never pay a set twice. Sets
// completed before page_points_start earn nothing.
export function computePageEvents(
  logs: ReadingLog[],
  books: Book[],
  challenged: Map<string, number>, // book id → page the reader was on when tagged
  rules: PageRules,
): EarnedEvent[] {
  const events: EarnedEvent[] = []
  const size = Math.max(1, rules.page_points_every)
  const logsByBook = new Map<string, ReadingLog[]>()
  for (const l of logs) {
    const arr = logsByBook.get(l.book_id)
    if (arr) arr.push(l)
    else logsByBook.set(l.book_id, [l])
  }

  for (const book of books) {
    const from = challenged.get(book.id)
    const bookLogs = logsByBook.get(book.id)
    if (from === undefined || !bookLogs) continue
    const sets = Math.floor((book.total_pages - from) / size)
    let reached = 0
    for (const l of [...bookLogs].sort((a, b) => a.date.localeCompare(b.date))) {
      while (reached < sets && from + (reached + 1) * size <= l.current_page) {
        reached++
        if (l.date < rules.page_points_start) continue
        const end = from + reached * size
        events.push({
          ref_key: `pages:${book.id}:${end}`,
          amount: rules.page_points_challenge,
          kind: 'pages',
          description: `Read pages ${end - size + 1}–${end} of “${book.title}” ★`,
        })
      }
    }
  }
  return events.filter((e) => e.amount > 0)
}

// Each set of pages is its own ledger row (so none can be paid twice), but a
// day of reading would flood the history. Merge the rows for one book on one
// day into a single line for display; the ledger itself is untouched.
export function collapsePages<T extends { kind: PointsKind; ref_key: string | null; amount: number; description: string; created_at: string }>(rows: T[]): T[] {
  const out: T[] = []
  const groups = new Map<string, { row: T; pages: number }>()
  for (const r of rows) {
    const range = /^Read pages (\d+)–(\d+) of “(.*)”( ★)?$/.exec(r.description)
    if (r.kind !== 'pages' || !r.ref_key || !range) { out.push(r); continue }
    const key = `${r.ref_key.split(':')[1]}|${new Date(r.created_at).toLocaleDateString('en-CA')}`
    const pages = Number(range[2]) - Number(range[1]) + 1
    const g = groups.get(key)
    if (g) { g.row.amount += r.amount; g.pages += pages; continue }
    const row = { ...r }
    groups.set(key, { row, pages })
    out.push(row)
  }
  for (const { row, pages } of groups.values()) {
    const m = /“(.*)”( ★)?$/.exec(row.description)!
    row.description = `Read ${pages} page${pages === 1 ? '' : 's'} of “${m[1]}”${m[2] ?? ''}`
  }
  return out
}

// Recompute a reader's automatic awards: insert any that are missing, and raise
// later streak days after a late entry. `changedDate` is the day whose log was
// just saved or removed. Returns what was newly earned (so the UI can celebrate
// it); a raised day appears with only the points it gained.
export async function syncPoints(supabase: SupabaseClient, userId: string, changedDate: string): Promise<PointsTransaction[]> {
  const [userRes, logsRes, booksRes, settingsRes] = await Promise.all([
    supabase.from('users').select('second_language').eq('id', userId).single(),
    selectAll<ReadingLog>((from, to) => supabase.from('reading_log').select('*').eq('user_id', userId).order('id').range(from, to)),
    supabase.from('books').select('*'),
    supabase.from('family_settings').select('*').eq('id', 1).single(),
  ])
  const err = userRes.error ?? booksRes.error ?? settingsRes.error
  if (err) throw new Error(err.message)
  const pageRules: PageRules = {
    // Defaults until the 2026-12-20 migration adds these columns.
    page_points_challenge: settingsRes.data?.page_points_challenge ?? 1,
    page_points_every: settingsRes.data?.page_points_every ?? 5,
    page_points_start: settingsRes.data?.page_points_start ?? '2026-12-20',
  }

  // Pages are paid separately so a problem there can never stop streak and
  // book points (for example if the migration has not been run yet).
  let pageRows: PointsTransaction[] = []
  try {
    const tagged = await supabase.from('book_challenges').select('book_id, from_page').eq('user_id', userId)
    const challenged = new Map<string, number>(tagged.error ? [] : (tagged.data ?? []).map((r) => [r.book_id, r.from_page ?? 0]))
    const pageEvents = computePageEvents(logsRes, booksRes.data ?? [], challenged, pageRules)
    if (pageEvents.length > 0) {
      const paid = await supabase
        .from('points_transactions')
        .upsert(pageEvents.map((e) => ({ ...e, user_id: userId })), { onConflict: 'user_id,ref_key', ignoreDuplicates: true })
        .select()
      if (paid.error) throw new Error(paid.error.message)
      pageRows = paid.data ?? []
    }
  } catch (e) {
    console.error('page points failed:', e)
  }

  const events = computeEarnedEvents(logsRes, booksRes.data ?? [], userRes.data ?? { second_language: null }, settingsRes.data)
  if (events.length === 0) return collapsePages(pageRows)

  const { data, error } = await supabase
    .from('points_transactions')
    .upsert(
      events.map((e) => ({ ...e, user_id: userId })),
      { onConflict: 'user_id,ref_key', ignoreDuplicates: true },
    )
    .select()
  if (error) throw new Error(error.message)
  const inserted: PointsTransaction[] = data ?? []

  const paid = await supabase
    .from('points_transactions')
    .select('id, ref_key, amount, description')
    .eq('user_id', userId)
    .eq('kind', 'streak')
  if (paid.error) throw new Error(paid.error.message)

  const raised: PointsTransaction[] = []
  for (const r of findRaises(events, paid.data ?? [], changedDate)) {
    const res = await supabase
      .from('points_transactions')
      .update({ amount: r.amount, description: r.description })
      .eq('id', r.id)
      .select()
      .single()
    if (res.error) throw new Error(res.error.message)
    if (r.gained > 0) raised.push({ ...res.data, amount: r.gained })
  }
  return [...inserted, ...raised, ...collapsePages(pageRows)]
}

export async function getBalance(supabase: SupabaseClient, userId: string): Promise<number> {
  const rows = await selectAll<{ amount: number }>((from, to) =>
    supabase.from('points_transactions').select('amount').eq('user_id', userId).order('created_at').order('id').range(from, to))
  return rows.reduce((s, r) => s + r.amount, 0)
}

// ---- Deleting a book --------------------------------------------------------

type PaidRow = Pick<PointsTransaction, 'id' | 'ref_key' | 'amount' | 'description'>

// Which paid streak days no longer hold up. A day is removed if nothing qualifies
// on it any more, and lowered if a removed day shortened the run before it.
// Only days on or after `since` are looked at, and points are never raised here.
export function planStreakCleanup(expected: EarnedEvent[], paid: PaidRow[], since: string) {
  const want = new Map(expected.filter((e) => e.kind === 'streak').map((e) => [e.ref_key, e]))
  const remove: string[] = []
  const lower: { id: string; amount: number; description: string }[] = []
  for (const t of paid) {
    if (!t.ref_key?.startsWith('streak:') || t.ref_key.slice('streak:'.length) < since) continue
    const e = want.get(t.ref_key)
    if (!e) remove.push(t.id)
    else if (e.amount < t.amount) lower.push({ id: t.id, amount: e.amount, description: e.description })
  }
  return { remove, lower }
}

const inChunks = async (ids: string[], run: (chunk: string[]) => PromiseLike<{ error: { message: string } | null }>) => {
  for (let i = 0; i < ids.length; i += 100) {
    const { error } = await run(ids.slice(i, i + 100))
    if (error) throw new Error(error.message)
  }
}

// Everything that came from a book goes when the book is deleted: its finish and
// page points, its challenge tags and its reading entries. Then each affected
// reader's streak is re-checked from the day it started, because a streak day
// that rested only on this book no longer exists. With dryRun it changes nothing
// and only reports what it would do.
export async function purgeBook(supabase: SupabaseClient, bookId: string, opts: { dryRun?: boolean } = {}) {
  const [rows, logs] = await Promise.all([
    selectAll<PointsTransaction>((from, to) =>
      supabase.from('points_transactions').select('*')
        .or(`ref_key.eq.book:${bookId},ref_key.like.pages:${bookId}:*`).order('id').range(from, to)),
    selectAll<ReadingLog>((from, to) => supabase.from('reading_log').select('*').eq('book_id', bookId).order('id').range(from, to)),
  ])
  const users = [...new Set([...rows.map((r) => r.user_id), ...logs.map((l) => l.user_id)])]
  // Streak days to re-check start at the earliest day this book touched. When the
  // entries are already gone, use the day its points were paid (minus one for time zones).
  const dayBefore = (iso: string) => new Date(Date.parse(iso.slice(0, 10)) - 86_400_000).toISOString().slice(0, 10)
  const since = [...logs.map((l) => l.date), ...rows.map((r) => dayBefore(r.created_at))].sort()[0] ?? '9999-12-31'

  const plan = { points: rows, logs: logs.length, since, streaks: {} as Record<string, { remove: string[]; lower: { id: string; amount: number; description: string }[] }> }
  if (!opts.dryRun) {
    await inChunks(rows.map((r) => r.id), (ids) => supabase.from('points_transactions').delete().in('id', ids))
    for (const t of [supabase.from('reading_log').delete().eq('book_id', bookId), supabase.from('book_challenges').delete().eq('book_id', bookId)]) {
      const { error } = await t
      if (error) throw new Error(error.message)
    }
  }

  for (const userId of users) {
    // In a dry run the book's own entries are still in the table, so leave them out.
    plan.streaks[userId] = await reconcileStreaks(supabase, userId, since, { ignoreBookId: opts.dryRun ? bookId : undefined, dryRun: opts.dryRun })
  }
  return plan
}

// Re-check one reader's paid streak days against their entries as they are now,
// from `since` on: remove a day nothing backs any more, and lower the days after
// a removed day. With dryRun it only reports. `ignoreBookId` treats that book's
// entries as already gone.
async function reconcileStreaks(supabase: SupabaseClient, userId: string, since: string, opts: { ignoreBookId?: string; dryRun?: boolean } = {}) {
  const [{ data: user }, allLogs, { data: books }, { data: settings }, paid] = await Promise.all([
    supabase.from('users').select('second_language').eq('id', userId).single(),
    selectAll<ReadingLog>((from, to) => supabase.from('reading_log').select('*').eq('user_id', userId).order('id').range(from, to)),
    supabase.from('books').select('*'),
    supabase.from('family_settings').select('*').eq('id', 1).single(),
    selectAll<PointsTransaction>((from, to) => supabase.from('points_transactions').select('*').eq('user_id', userId).eq('kind', 'streak').order('id').range(from, to)),
  ])
  const remaining = opts.ignoreBookId ? allLogs.filter((l) => l.book_id !== opts.ignoreBookId) : allLogs
  const expected = computeEarnedEvents(remaining, books ?? [], user ?? { second_language: null }, settings)
  const fix = planStreakCleanup(expected, paid, since)
  if (!opts.dryRun) {
    await inChunks(fix.remove, (ids) => supabase.from('points_transactions').delete().in('id', ids))
    for (const l of fix.lower) {
      const { error } = await supabase.from('points_transactions').update({ amount: l.amount, description: l.description }).eq('id', l.id)
      if (error) throw new Error(error.message)
    }
  }
  return { ...fix, points: fix.remove.reduce((n, id) => n + (paid.find((t) => t.id === id)?.amount ?? 0), 0) + fix.lower.reduce((n, l) => n + ((paid.find((t) => t.id === l.id)?.amount ?? 0) - l.amount), 0) }
}

// Which of a reader's points for one book are no longer backed by their entries:
// the finishing points if they are no longer on the last page, and any page-points
// set that ends beyond the furthest page they have now reached.
export function planEntryRevocation(rows: Pick<PointsTransaction, 'id' | 'ref_key'>[], bookId: string, totalPages: number, maxPage: number): string[] {
  return rows
    .filter((r) => (r.ref_key === `book:${bookId}` ? maxPage < totalPages : r.ref_key?.startsWith(`pages:${bookId}:`) && Number(r.ref_key.split(':')[2]) > maxPage))
    .map((r) => r.id)
}

// Deleting a reading entry takes back the points that rested on it, and only
// those: anything another entry still supports stays. Returns the points removed.
export async function revokeForEntry(supabase: SupabaseClient, userId: string, bookId: string, date: string): Promise<number> {
  const [{ data: book }, logs, rows] = await Promise.all([
    supabase.from('books').select('total_pages').eq('id', bookId).single(),
    selectAll<ReadingLog>((from, to) => supabase.from('reading_log').select('*').eq('user_id', userId).eq('book_id', bookId).order('id').range(from, to)),
    selectAll<PointsTransaction>((from, to) =>
      supabase.from('points_transactions').select('*').eq('user_id', userId)
        .or(`ref_key.eq.book:${bookId},ref_key.like.pages:${bookId}:*`).order('id').range(from, to)),
  ])
  const maxPage = logs.reduce((m, l) => Math.max(m, l.current_page), 0)
  const gone = planEntryRevocation(rows, bookId, book?.total_pages ?? Infinity, maxPage)
  await inChunks(gone, (ids) => supabase.from('points_transactions').delete().in('id', ids))
  const streaks = await reconcileStreaks(supabase, userId, date)
  return rows.filter((r) => gone.includes(r.id)).reduce((n, r) => n + r.amount, 0) + streaks.points
}
