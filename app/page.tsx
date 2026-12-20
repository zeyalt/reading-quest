'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Book, ReadingLog, DAY_NAMES, Reward } from '@/lib/types'
import {
  todayLocal,
  getPagesReadOnDate,
  getReadingDates,
  getStreak,
  isComplete,
} from '@/lib/utils'
import { useUser } from '@/components/UserContext'
import { greeting } from '@/lib/greeting'
import StreakBadge from '@/components/StreakBadge'
import WeekChart from '@/components/WeekChart'
import CategoryIcon from '@/components/CategoryIcon'
import FamilyGoalCard, { Goal } from '@/components/FamilyGoalCard'
import PointsCard, { PointsSummary } from '@/components/PointsCard'
import InProgressCard from '@/components/InProgressCard'
import { Star, BarChart2, Flame, ChevronRight, ChevronLeft } from 'lucide-react'

export default function Dashboard() {
  const { user } = useUser()
  const [books, setBooks] = useState<Book[]>([])
  const [logs, setLogs] = useState<ReadingLog[]>([])
  const [loading, setLoading] = useState(true)
  const [calMonthOffset, setCalMonthOffset] = useState(0)
  const [summary, setSummary] = useState<PointsSummary | null>(null)
  const [rewards, setRewards] = useState<Reward[]>([])
  const [goal, setGoal] = useState<Goal | null>(null)
  const [goalFailed, setGoalFailed] = useState(false)
  const points = summary?.balance ?? null

  const today = todayLocal()

  const load = useCallback(async () => {
    if (!user) return
    // Everything the screen needs is requested at once. The points, shop and
    // family-goal cards fill in as theirs arrive and don't hold the page back.
    fetch(`/api/points?user_id=${user.id}&summary=1`).then((r) => (r.ok ? r.json() : null)).then((s) => s && setSummary(s)).catch(() => {})
    fetch('/api/rewards').then((r) => (r.ok ? r.json() : [])).then(setRewards).catch(() => {})
    fetch(`/api/family-goal?month=${todayLocal().slice(0, 7)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then(setGoal)
      .catch(() => setGoalFailed(true))
    const [bRes, lRes] = await Promise.all([
      fetch('/api/books'),
      fetch(`/api/reading-log?user_id=${user.id}&limit=1000`),
    ])
    setBooks(await bRes.json())
    setLogs(await lRes.json())
    setLoading(false)
  }, [user])

  useEffect(() => { load() }, [load])

  // ----------------------------- Derived data ---------------------------
  const streak = getStreak(logs)
  const booksCompleted = books.filter((b) => isComplete(b, logs)).length

  const totalPages = useMemo(() => {
    let total = 0
    for (const book of books) {
      const bookLogs = logs
        .filter((l) => l.book_id === book.id)
        .sort((a, b) => a.date.localeCompare(b.date))
      if (bookLogs.length > 0) total += bookLogs[bookLogs.length - 1].current_page
    }
    return total
  }, [books, logs])

  // Past 7 days: a rolling 7-day window ending today (index 0 = today, then
  // back 6 days). Each entry tells the diary widget what was logged.
  const past7 = useMemo(() => {
    const t = new Date(today + 'T00:00:00Z')
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(t)
      d.setUTCDate(t.getUTCDate() - i) // 0 (today), -1, ..., -6
      const dateStr = d.toISOString().split('T')[0]
      const jsDay = d.getUTCDay()
      const dow = jsDay === 0 ? 6 : jsDay - 1
      const items = books
        .map((b) => ({ book: b, delta: getPagesReadOnDate(b.id, dateStr, logs) }))
        .filter((x) => x.delta > 0)
      const totalDelta = items.reduce((s, x) => s + x.delta, 0)
      return {
        date: dateStr,
        dayLabel: DAY_NAMES[dow],
        dayOfMonth: d.getUTCDate(),
        items,
        totalDelta,
      }
    })
  }, [today, books, logs])

  // Streak calendar: every day in the calendar month (with navigation via calMonthOffset)
  const calendar = useMemo(() => {
    const cursor = new Date() // local device time
    cursor.setMonth(cursor.getMonth() + calMonthOffset)
    const year = cursor.getFullYear()
    const month = cursor.getMonth()
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    // Green a day only if pages actually advanced (matches the Past-7 list),
    // not merely because a log row exists for that date.
    const readDates = getReadingDates(logs)
    const cells: Array<{ date: string; read: boolean; today: boolean; empty: boolean }> = []
    const firstDay = new Date(year, month, 1)
    const padStart = firstDay.getDay() === 0 ? 6 : firstDay.getDay() - 1
    for (let i = 0; i < padStart; i++) cells.push({ date: '', read: false, today: false, empty: true })
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      cells.push({ date: dateStr, read: readDates.has(dateStr), today: dateStr === today, empty: false })
    }
    return { cells, monthLabel: cursor.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) }
  }, [today, logs, calMonthOffset])


  // ----------------------------- Render ---------------------------------
  if (!user || loading) {
    return (
      <div className="p-4">
        <div className="skeleton h-16 w-full mb-4 rounded-2xl" />
        <div className="skeleton h-24 w-full mb-4 rounded-2xl" />
        <div className="skeleton h-20 w-full mb-4 rounded-2xl" />
        <div className="skeleton h-40 w-full rounded-2xl" />
      </div>
    )
  }

  const accent = user.avatar_color
  const hello = greeting(user.name, streak, past7[0].totalDelta, today, new Date().getHours())

  return (
    <div className="p-4 tab-content">
      {/* Hero — a big sticker banner with a sun-ray glow behind the greeting */}
      <div
        className="sticker pop relative overflow-hidden p-4 mb-5"
        style={{
          ['--i' as string]: 0,
          background: `linear-gradient(135deg, ${user.avatar_color} 0%, var(--candy-sun) 100%)`,
        }}
      >
        {/* Decorative bubbles for depth */}
        <div aria-hidden className="absolute rounded-full" style={{ width: 120, height: 120, top: -50, right: -30, background: 'rgba(255,255,255,0.18)' }} />
        <div aria-hidden className="absolute rounded-full" style={{ width: 70, height: 70, bottom: -30, right: 60, background: 'rgba(255,255,255,0.12)' }} />
        <div className="relative flex items-center gap-3 mb-3">
          <span aria-hidden className="flex items-center justify-center rounded-2xl flex-shrink-0 text-3xl" style={{ width: 52, height: 52, background: '#FFFFFF', border: '2px solid #1A1A1A' }}>
            {user.avatar_emoji}
          </span>
          {/* Dark shadow keeps white text readable on the yellow end. */}
          <div className="min-w-0 text-white" style={{ textShadow: '0 1px 3px rgba(0,0,0,0.5)' }}>
            <p className="text-xs font-extrabold">{hello.hello}</p>
            <h1 className="text-xl leading-tight">{hello.title}</h1>
            <p className="text-sm font-bold leading-snug">{hello.subtitle}</p>
          </div>
        </div>
        <div className="relative flex flex-wrap gap-2">
          <StreakBadge streak={streak} />
          {points !== null && (
            <Link
              href="/rewards"
              className="pressable flex items-center gap-1.5 px-3 py-1.5 rounded-full font-extrabold text-sm"
              style={{ background: '#FFFFFF', color: '#1A1A1A', border: '2px solid #1A1A1A' }}
              aria-label={`${points} points — open rewards`}
            >
              <Star size={16} color="#B7791F" fill="#FFD93D" />
              <span>{points} points</span>
            </Link>
          )}
        </div>
      </div>

      {summary && <PointsCard summary={summary} rewards={rewards} index={2} />}

      <FamilyGoalCard goal={goal} failed={goalFailed} index={2} />

      {/* Stats triplet — each a coloured sticker tile */}
      <div className="grid grid-cols-3 gap-3 mb-5">
        {[
          { label: 'Pages Read', value: totalPages, c: 'var(--candy-grape)', ink: 'var(--candy-grape-ink)' },
          { label: 'Books Done', value: booksCompleted, c: 'var(--candy-sky)', ink: 'var(--candy-sky-ink)' },
          { label: 'Day Streak', value: streak, c: 'var(--candy-rose)', ink: 'var(--candy-rose-ink)' },
        ].map((stat, idx) => (
          <div
            key={stat.label}
            className="sticker pop p-3 text-center"
            style={{
              ['--i' as string]: 2 + idx,
              background: `color-mix(in srgb, ${stat.c} 16%, var(--color-card))`,
            }}
          >
            <div className="text-2xl font-extrabold leading-none" style={{ color: stat.ink, fontWeight: 700 }}>{stat.value}</div>
            <div className="text-[11px] font-extrabold mt-1" style={{ color: 'var(--color-muted)' }}>{stat.label}</div>
          </div>
        ))}
      </div>

      <InProgressCard books={books} logs={logs} today={today} index={5} />

      {/* Past 7 days — chart summary + tappable detail rows */}
      <div
        className="sticker pop p-4 mb-5"
        style={{ ['--i' as string]: 5, background: 'var(--color-card)' }}
      >
        <div className="flex items-center gap-2 mb-3">
          <span className="flex items-center justify-center rounded-xl" style={{ width: 30, height: 30, background: 'color-mix(in srgb, var(--candy-sky) 18%, transparent)', color: 'var(--candy-sky-ink)' }}>
            <BarChart2 size={17} />
          </span>
          <h2 className="text-lg">Past 7 Days</h2>
        </div>

        {/* Mini bar chart */}
        <div className="mb-4">
          <WeekChart
            data={[...past7].reverse().map((d) => d.totalDelta)}
            labels={[...past7].reverse().map((d) => d.dayLabel)}
            highlightIdx={past7.length - 1}
          />
        </div>

        {/* Divider */}
        <div style={{ height: 1, background: 'var(--color-surface)', marginBottom: 12 }} />

        {/* Detail list */}
        <div className="flex flex-col gap-1.5">
          {past7.map((day) => (
            <Link
              key={day.date}
              href={`/diary?d=${day.date}`}
              className="pressable rounded-xl px-2.5 py-2 flex items-center gap-2.5"
              style={{
                background: 'var(--color-bg)',
                border: '2px solid var(--color-surface)',
              }}
            >
              {/* Calendar-tile badge: day name on top, day-of-month underneath. */}
              <div
                className="rounded-lg flex flex-col items-center justify-center flex-shrink-0"
                style={{ background: day.totalDelta > 0 ? 'var(--candy-teal)' : 'var(--color-surface)', width: 38, height: 40 }}
              >
                <span className="text-[9px] font-bold leading-none uppercase" style={{ color: day.totalDelta > 0 ? 'rgba(255,255,255,0.85)' : 'var(--color-muted)' }}>
                  {day.dayLabel}
                </span>
                <span className="text-base font-extrabold leading-tight" style={{ color: day.totalDelta > 0 ? '#fff' : 'var(--color-text)' }}>
                  {day.dayOfMonth}
                </span>
              </div>
              <div className="flex-1 min-w-0">
                {day.items.length === 0 ? (
                  <p className="text-xs" style={{ color: 'var(--color-muted)' }}>
                    No reading logged
                  </p>
                ) : (
                  <div className="flex flex-col gap-1">
                    {day.items.map((x) => (
                      <div key={x.book.id} className="flex items-center gap-1 text-xs">
                        <CategoryIcon category={x.book.category} size={9} containerSize={16} />
                        {/* Delta is inline-trailing so it stays attached to the
                            last word of the title instead of flying to the far
                            right when the title wraps to a second line. */}
                        <span className="font-bold leading-snug">
                          {x.book.title}
                          <span className="font-normal" style={{ color: 'var(--color-muted)', whiteSpace: 'nowrap' }}> +{x.delta}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {day.totalDelta > 0 && (
                <span className="text-[11px] font-bold flex-shrink-0 tabular-nums" style={{ color: 'var(--candy-teal-ink)' }}>
                  {day.totalDelta} pg
                </span>
              )}
              <ChevronRight size={12} color="var(--color-subtle)" />
            </Link>
          ))}
        </div>
      </div>

      {/* Streak calendar */}
      <div
        className="sticker pop p-4 mb-5"
        style={{ ['--i' as string]: 6, background: 'var(--color-card)' }}
      >
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <span className="flex items-center justify-center rounded-xl" style={{ width: 30, height: 30, background: 'color-mix(in srgb, var(--candy-orange) 18%, transparent)', color: 'var(--candy-orange-ink)' }}>
              <Flame size={17} className={streak > 0 ? 'flame-pulse' : undefined} />
            </span>
            <h2 className="text-lg">
              Streak · {streak} day{streak === 1 ? '' : 's'}
            </h2>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={() => setCalMonthOffset((o) => o - 1)} className="p-1 rounded hover:opacity-70 transition-opacity">
              <ChevronLeft size={14} color="var(--color-muted)" />
            </button>
            <span className="text-xs font-bold" style={{ color: 'var(--color-muted)', minWidth: 80, textAlign: 'center' }}>
              {calendar.monthLabel}
            </span>
            <button
              onClick={() => setCalMonthOffset((o) => Math.min(0, o + 1))}
              style={{ opacity: calMonthOffset === 0 ? 0.3 : 1 }}
              disabled={calMonthOffset === 0}
              className="p-1 rounded hover:opacity-70 transition-opacity disabled:cursor-not-allowed"
            >
              <ChevronRight size={14} color="var(--color-muted)" />
            </button>
          </div>
        </div>
        <div className="grid grid-cols-7 gap-1">
          {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => (
            <div key={i} className="text-center text-[10px] font-bold" style={{ color: 'var(--color-muted)' }}>{d}</div>
          ))}
          {calendar.cells.map((cd, i) => (
            <div
              key={i}
              className="aspect-square rounded-lg flex items-center justify-center text-[10px] font-extrabold"
              style={{
                background: cd.empty
                  ? 'transparent'
                  : cd.today
                    ? accent
                    : cd.read
                      ? 'var(--candy-teal)'
                      : 'var(--color-surface)',
                color: cd.today || cd.read ? '#FFFFFF' : cd.empty ? 'transparent' : 'var(--color-muted)',
                border: cd.today || cd.read ? '2px solid var(--ink)' : '2px solid transparent',
                boxShadow: cd.today ? '2px 2px 0 0 var(--ink)' : 'none',
              }}
            >
              {!cd.empty && new Date(cd.date + 'T12:00:00').getDate()}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
