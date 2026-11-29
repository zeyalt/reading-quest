import type { SupabaseClient } from '@supabase/supabase-js'
import type { Book, FamilySettings, PointsKind, PointsTransaction, ReadingLog, ReadingPlan, User } from './types'
import { pagesByDate } from './utils'

export interface EarnedEvent {
  ref_key: string
  amount: number
  kind: PointsKind
  description: string
}

type Rules = Pick<
  FamilySettings,
  'streak_cap' | 'streak_requires_target' | 'book_points_main' | 'book_points_second' | 'points_start_date'
>

function nextDay(date: string): string {
  const d = new Date(date + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

function dayOfWeek(date: string): number {
  const js = new Date(date + 'T00:00:00Z').getUTCDay()
  return js === 0 ? 6 : js - 1 // 0=Mon … 6=Sun
}

function shortDate(date: string): string {
  return new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

// Every automatic award a reader has earned, derived purely from their logs.
// Deterministic and keyed by ref_key, so the caller can insert-if-missing and
// re-running never double-pays.
//
// Streak: day n of an unbroken run earns n points (capped at streak_cap if
// set). A day counts when pages moved forward; if streak_requires_target is on,
// it must also meet that weekday's plan target (days without a planned
// language need only some reading). Runs that started before
// points_start_date keep their length, but only days on/after it pay out.
//
// Book: finishing a book pays book_points_second if it is in the reader's
// second language, otherwise book_points_main.
export function computeEarnedEvents(
  logs: ReadingLog[],
  books: Book[],
  plan: ReadingPlan[],
  user: Pick<User, 'second_language'>,
  rules: Rules,
): EarnedEvent[] {
  const events: EarnedEvent[] = []
  const start = rules.points_start_date

  // ---- Streaks
  const planByDow = new Map(plan.map((p) => [p.day_of_week, p]))
  const pages = pagesByDate(logs)
  const qualifying = [...pages.entries()]
    .filter(([date, n]) => {
      if (n <= 0) return false
      if (!rules.streak_requires_target) return true
      const p = planByDow.get(dayOfWeek(date))
      return !p?.language || n >= p.target_pages
    })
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

// Recompute a reader's automatic awards: insert any that are missing, and raise
// later streak days after a late entry. `changedDate` is the day whose log was
// just saved or removed. Returns what was newly earned (so the UI can celebrate
// it); a raised day appears with only the points it gained.
export async function syncPoints(supabase: SupabaseClient, userId: string, changedDate: string): Promise<PointsTransaction[]> {
  const [userRes, logsRes, booksRes, planRes, settingsRes] = await Promise.all([
    supabase.from('users').select('second_language').eq('id', userId).single(),
    supabase.from('reading_log').select('*').eq('user_id', userId),
    supabase.from('books').select('*'),
    supabase.from('reading_plan').select('*').eq('user_id', userId),
    supabase.from('family_settings').select('*').eq('id', 1).single(),
  ])
  const err = userRes.error ?? logsRes.error ?? booksRes.error ?? planRes.error ?? settingsRes.error
  if (err) throw new Error(err.message)

  const events = computeEarnedEvents(logsRes.data ?? [], booksRes.data ?? [], planRes.data ?? [], userRes.data ?? { second_language: null }, settingsRes.data)
  if (events.length === 0) return []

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
  return [...inserted, ...raised]
}

export async function getBalance(supabase: SupabaseClient, userId: string): Promise<number> {
  const { data, error } = await supabase.from('points_transactions').select('amount').eq('user_id', userId)
  if (error) throw new Error(error.message)
  return data.reduce((s, r) => s + r.amount, 0)
}
