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

export const PAGE_BLOCK = 10

type PageRules = Pick<FamilySettings, 'page_points_base' | 'page_points_challenge' | 'page_points_start'>

// Points for pages read. Every 10-page block of a book (the last block ends at
// the final page) pays once, the first time the reader's page reaches its end.
// Keyed by book and block, not by day, so logging a day late, fixing a page
// number, or re-reading can never pay a block twice. Blocks reached before
// page_points_start earn nothing. A block pays the challenge rate if a parent
// had tagged the book for this reader when it was first paid.
export function computePageEvents(
  logs: ReadingLog[],
  books: Book[],
  challenged: Set<string>,
  rules: PageRules,
): EarnedEvent[] {
  const events: EarnedEvent[] = []
  const logsByBook = new Map<string, ReadingLog[]>()
  for (const l of logs) {
    const arr = logsByBook.get(l.book_id)
    if (arr) arr.push(l)
    else logsByBook.set(l.book_id, [l])
  }

  for (const book of books) {
    const bookLogs = logsByBook.get(book.id)
    if (!bookLogs || book.total_pages <= 0) continue
    const challenge = challenged.has(book.id)
    const amount = challenge ? rules.page_points_challenge : rules.page_points_base
    const blocks = Math.ceil(book.total_pages / PAGE_BLOCK)
    let reached = 0
    for (const l of [...bookLogs].sort((a, b) => a.date.localeCompare(b.date))) {
      while (reached < blocks && Math.min((reached + 1) * PAGE_BLOCK, book.total_pages) <= l.current_page) {
        reached++
        if (l.date < rules.page_points_start) continue
        const from = (reached - 1) * PAGE_BLOCK + 1
        const to = Math.min(reached * PAGE_BLOCK, book.total_pages)
        events.push({
          ref_key: `pages:${book.id}:${reached}`,
          amount,
          kind: 'pages',
          description: `Read pages ${from}–${to} of “${book.title}”${challenge ? ' ★' : ''}`,
        })
      }
    }
  }
  return events.filter((e) => e.amount > 0)
}

// Each 10-page block is its own ledger row (so none can be paid twice), but a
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
    page_points_base: settingsRes.data?.page_points_base ?? 1,
    page_points_challenge: settingsRes.data?.page_points_challenge ?? 2,
    page_points_start: settingsRes.data?.page_points_start ?? '2026-12-20',
  }

  // Pages are paid separately so a problem there can never stop streak and
  // book points (for example if the migration has not been run yet).
  let pageRows: PointsTransaction[] = []
  try {
    const tagged = await supabase.from('book_challenges').select('book_id').eq('user_id', userId)
    const challenged = new Set<string>(tagged.error ? [] : (tagged.data ?? []).map((r) => r.book_id))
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
