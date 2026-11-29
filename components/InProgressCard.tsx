'use client'

import { useState } from 'react'
import Link from 'next/link'
import { BookOpen } from 'lucide-react'
import type { Book, ReadingLog } from '@/lib/types'

const SHOWN = 5

function daysAgo(date: string, today: string): string {
  const n = Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000)
  if (n <= 0) return 'today'
  if (n === 1) return 'yesterday'
  if (n < 14) return `${n} days ago`
  if (n < 60) return `${Math.floor(n / 7)} weeks ago`
  return `${Math.floor(n / 30)} months ago`
}

// Books started but not finished, closest to the end first.
export default function InProgressCard({ books, logs, today, index }: { books: Book[]; logs: ReadingLog[]; today: string; index: number }) {
  const [all, setAll] = useState(false)

  const items = books
    .map((book) => {
      const last = logs.filter((l) => l.book_id === book.id).sort((a, b) => b.date.localeCompare(a.date))[0]
      return { book, last, percent: last ? Math.floor((last.current_page / book.total_pages) * 100) : 0 }
    })
    .filter((x) => x.last && x.last.current_page > 0 && x.last.current_page < x.book.total_pages)
    .sort((a, b) => b.percent - a.percent || b.last.date.localeCompare(a.last.date))

  if (items.length === 0) return null

  return (
    <div className="sticker pop p-4 mb-5" style={{ ['--i' as string]: index, background: 'var(--color-card)' }}>
      <div className="flex items-center gap-2 mb-3">
        <span className="flex items-center justify-center rounded-xl flex-shrink-0" style={{ width: 30, height: 30, background: 'color-mix(in srgb, var(--candy-grape) 18%, transparent)', color: 'var(--candy-grape-ink)' }}>
          <BookOpen size={17} />
        </span>
        <h2 className="text-base flex-1">Still Reading</h2>
        <span className="text-xs font-bold" style={{ color: 'var(--color-muted)' }}>{items.length} book{items.length === 1 ? '' : 's'}</span>
      </div>

      <div className="flex flex-col gap-3">
        {(all ? items : items.slice(0, SHOWN)).map(({ book, last, percent }) => (
          <Link key={book.id} href="/diary" className="pressable block">
            <div className="flex items-baseline justify-between gap-2 mb-1">
              <span className="text-sm font-bold leading-snug">{book.title}</span>
              <span className="text-sm font-extrabold tabular-nums flex-shrink-0">{percent}%</span>
            </div>
            <div className="h-2 rounded-full overflow-hidden mb-1" style={{ background: 'var(--color-surface)' }}>
              <div className="h-full rounded-full" style={{ width: `${percent}%`, background: 'var(--candy-teal)' }} />
            </div>
            <p className="text-[11px]" style={{ color: 'var(--color-muted)' }}>
              {book.total_pages - last.current_page} pages left · last read {daysAgo(last.date, today)}
            </p>
          </Link>
        ))}
      </div>

      {items.length > SHOWN && (
        <button onClick={() => setAll((v) => !v)} className="w-full mt-3 text-sm font-extrabold" style={{ minHeight: 44, color: 'var(--color-primary)' }}>
          {all ? 'Show fewer' : `Show all ${items.length}`}
        </button>
      )}
    </div>
  )
}
