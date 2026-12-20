'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Star, X } from 'lucide-react'
import FilterDropdown from '@/components/FilterDropdown'
import { Book, BookChallenge, ReadingLog, User, CATEGORIES, CATEGORY_COLORS, LANGUAGES, Language, categoryOf } from '@/lib/types'

interface Props {
  books: Book[]
  readers: User[]
  challenges: BookChallenge[]
  onChallenge: (book: Book) => void
  search: string
  language: Language | 'All'
  onLanguageChange: (l: Language | 'All') => void
}

// Each reader's latest page and date per book.
type Progress = Record<string, Record<string, { page: number; date: string }>> // bookId → userId

// White or near-black, whichever reads better on the spine colour.
function textOn(hex: string): string {
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.36 ? '#1A1A1A' : '#FFFFFF'
}

// The library as a bookcase: one shelf per genre, scrolled up and down, with
// each shelf swiped left and right. On a shelf, books being read come first
// (most recently read at the front), then the rest A–Z so series stay together.
export default function ShelfView({ books, readers, challenges: tagged, onChallenge, search, language, onLanguageChange }: Props) {
  const [progress, setProgress] = useState<Progress | null>(null)
  const [who, setWho] = useState<string>('all')
  const [selected, setSelected] = useState<Book | null>(null)
  const [readingOnly, setReadingOnly] = useState(false)
  const challenges = new Set(tagged.map((t) => `${t.user_id}:${t.book_id}`)) // 'userId:bookId'

  useEffect(() => {
    if (readers.length === 0) return
    let cancelled = false
    ;(async () => {
      const logs: ReadingLog[][] = await Promise.all(
        readers.map((u) => fetch(`/api/reading-log?user_id=${u.id}&limit=1000`).then((r) => r.json())),
      )
      const map: Progress = {}
      readers.forEach((u, i) => {
        for (const l of [...logs[i]].sort((a, b) => a.date.localeCompare(b.date))) {
          ;(map[l.book_id] ??= {})[u.id] = { page: l.current_page, date: l.date }
        }
      })
      if (!cancelled) setProgress(map)
    })()
    return () => { cancelled = true }
  }, [readers])

  if (!progress) return <div className="skeleton h-96 w-full rounded-2xl" />

  const ids = who === 'all' ? readers.map((r) => r.id) : [who]
  const finishedBy = (b: Book, id: string) => (progress[b.id]?.[id]?.page ?? -1) >= b.total_pages
  const isChallenge = (b: Book, id: string) => challenges.has(`${id}:${b.id}`)
  const isRead = (b: Book) => ids.some((id) => finishedBy(b, id))
  // Date a selected reader last read this book, if they have started it and not
  // finished it yet. Empty when nobody selected is mid-book.
  const readingSince = (b: Book) =>
    ids.reduce((d, id) => {
      const p = progress[b.id]?.[id]
      return p && p.page > 0 && p.page < b.total_pages && p.date > d ? p.date : d
    }, '')

  const q = search.trim().toLowerCase()
  const visible = books.filter((b) =>
    (language === 'All' || b.language === language) &&
    (!q || b.title.toLowerCase().includes(q) || (b.author ?? '').toLowerCase().includes(q)))

  const readingCount = visible.filter((b) => readingSince(b)).length
  const shown = readingOnly ? visible.filter((b) => readingSince(b)) : visible

  const shelves = CATEGORIES.map((genre) => ({
    genre,
    books: shown
      .filter((b) => categoryOf(b.category) === genre)
      .sort((a, b) => readingSince(b).localeCompare(readingSince(a)) || a.title.localeCompare(b.title, 'en', { numeric: true })),
  })).filter((s) => s.books.length > 0)

  return (
    <>
      <div className="flex gap-2 mb-2">
        <FilterDropdown<string>
          label="Whose books"
          value={who}
          onChange={setWho}
          options={[{ value: 'all', label: 'Everyone' }, ...readers.map((r) => ({ value: r.id, label: r.name }))]}
        />
        <FilterDropdown<Language | 'All'>
          label="Filter by language"
          value={language}
          onChange={onLanguageChange}
          options={[{ value: 'All', label: 'All languages' }, ...LANGUAGES.map((l) => ({ value: l, label: l }))]}
        />
      </div>

      <button
        onClick={() => setReadingOnly((v) => !v)}
        aria-pressed={readingOnly}
        className="sticker-sm sticker-press flex items-center justify-between gap-2 w-full px-3 mb-2 text-sm font-extrabold"
        style={{
          minHeight: 44,
          background: readingOnly ? 'var(--color-primary)' : 'var(--color-card)',
          color: readingOnly ? '#FFFFFF' : 'var(--color-text)',
        }}
      >
        <span className="flex items-center gap-2">
          <span aria-hidden style={{ width: 7, height: 15, background: '#FFC93C', border: '1.5px solid #1A1A1A', clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 75%, 0 100%)' }} />
          Currently reading
        </span>
        <span className="tabular-nums">{readingCount}</span>
      </button>

      <p className="text-xs font-bold mb-2 px-1" style={{ color: 'var(--color-muted)' }}>
        {readingOnly
          ? 'Started but not finished yet'
          : `${visible.filter(isRead).length} of ${visible.length} read · ribbon = reading · faded = new`}
      </p>

      {shelves.length === 0 ? (
        <p className="text-sm text-center py-8" style={{ color: 'var(--color-muted)' }}>
          {readingOnly ? `${who === 'all' ? 'Nobody' : readers.find((r) => r.id === who)?.name} is partway through a book right now.` : 'No books match.'}
        </p>
      ) : (
        // Edge to edge (-mx-4 cancels the page padding) so shelves swipe off-screen.
        <div className="-mx-4" aria-label="Bookcase">
          {shelves.map((shelf) => (
            <section key={shelf.genre} className="pb-3">
              <div className="flex items-baseline justify-between gap-2 px-4 mb-1">
                <h2 className="text-base">
                  {shelf.genre} <span className="text-xs" style={{ color: 'var(--color-muted)' }}>· {shelf.books.length}</span>
                </h2>
                <span className="text-[11px]" style={{ color: 'var(--color-muted)' }}>{shelf.books.filter(isRead).length} read</span>
              </div>
              <div className="overflow-x-auto px-3.5 pb-1" style={{ scrollbarWidth: 'none' }}>
                <div className="inline-flex flex-col min-w-full">
                  <div className="flex items-end gap-[5px] px-1 pt-1">
                    {shelf.books.map((b) => {
                      const colour = CATEGORY_COLORS[categoryOf(b.category)]
                      const done = ids.filter((id) => finishedBy(b, id))
                      const reading = !!readingSince(b)
                      return (
                        <button
                          key={b.id}
                          onClick={() => setSelected(b)}
                          aria-label={`${b.title}, ${done.length ? 'read' : reading ? 'reading now' : 'not started'}`}
                          className="relative flex-none flex items-center justify-center overflow-hidden cursor-pointer"
                          style={{
                            width: Math.max(24, Math.min(38, Math.round(22 + b.total_pages / 10))),
                            height: Math.max(142, Math.min(170, Math.round(138 + b.total_pages / 5))),
                            padding: '18px 2px 12px',
                            background: colour,
                            opacity: done.length || reading ? 1 : 0.4,
                            border: '2px solid #1A1A1A',
                            borderRadius: '4px 4px 3px 3px',
                            boxShadow: 'inset -3px 0 0 rgba(0,0,0,0.18), inset 2px 0 0 rgba(255,255,255,0.28)',
                          }}
                        >
                          {ids.some((id) => isChallenge(b, id)) && (
                            <span aria-hidden className="absolute font-extrabold leading-none" style={{ top: 3, left: 3, fontSize: 10, color: '#FFC93C', textShadow: '0 0 2px #1A1A1A, 0 0 2px #1A1A1A' }}>★</span>
                          )}
                          {reading && (
                            <span aria-hidden className="absolute" style={{ top: -2, right: 3, width: 6, height: 17, background: '#FFC93C', border: '1.5px solid #1A1A1A', clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 75%, 0 100%)' }} />
                          )}
                          <span
                            className="overflow-hidden font-bold"
                            style={{ writingMode: 'vertical-rl', fontSize: 9, lineHeight: 1.05, maxWidth: '100%', maxHeight: '100%', color: textOn(colour) }}
                          >
                            {/* Drop bracketed translations so more of the title fits. */}
                            {b.title.replace(/\s*\([^)]*\)\s*/g, ' ').trim()}
                          </span>
                          <span aria-hidden className="absolute left-0 right-0 flex justify-center gap-px" style={{ bottom: 4 }}>
                            {done.map((id) => (
                              <span key={id} className="rounded-full" style={{ width: 6, height: 6, border: '1px solid #FFFFFF', background: readers.find((r) => r.id === id)?.avatar_color }} />
                            ))}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                  <div style={{ height: 10, margin: '0 -2px 4px', border: '2.5px solid #1A1A1A', borderRadius: 4, background: '#C98B55' }} />
                </div>
              </div>
            </section>
          ))}
        </div>
      )}

      {selected && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center" style={{ background: 'rgba(0,0,0,0.45)' }} onClick={() => setSelected(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={selected.title}
            tabIndex={-1}
            ref={(el) => { if (el && !el.contains(document.activeElement)) el.focus() }}
            onKeyDown={(e) => { if (e.key === 'Escape') setSelected(null) }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[480px] max-h-[80dvh] overflow-y-auto p-5 outline-none"
            style={{ background: 'var(--color-card)', borderTop: '3px solid var(--ink)', borderRadius: '24px 24px 0 0' }}
          >
            <div className="flex items-start gap-2 mb-3">
              <div className="flex-1 min-w-0">
                <h2 className="text-lg leading-tight">{selected.title}</h2>
                {selected.author && <p className="text-sm" style={{ color: 'var(--color-muted)' }}>{selected.author}</p>}
                <p className="text-xs font-bold mt-1" style={{ color: 'var(--color-muted)' }}>
                  {selected.total_pages} pages · {selected.language} · {categoryOf(selected.category)}
                </p>
              </div>
              <button onClick={() => setSelected(null)} className="w-11 h-11 flex items-center justify-center rounded-xl flex-shrink-0" aria-label="Close">
                <X size={18} color="var(--color-muted)" />
              </button>
            </div>

            <div className="flex flex-col gap-2 mb-4">
              {readers.map((r) => {
                const page = progress[selected.id]?.[r.id]?.page ?? 0
                const finished = finishedBy(selected, r.id)
                return (
                  <div key={r.id} className="rounded-xl px-3 py-2" style={{ background: 'var(--color-bg)' }}>
                    <div className="flex justify-between text-sm font-bold mb-1">
                      <span>{r.avatar_emoji} {r.name}{isChallenge(selected, r.id) && <span className="ml-1.5 text-xs font-extrabold" style={{ color: 'var(--candy-orange-ink)' }}>★ Challenge</span>}</span>
                      <span style={{ color: finished ? 'var(--success-fg)' : 'var(--color-muted)' }}>
                        {finished ? 'Finished' : page > 0 ? `Page ${page} of ${selected.total_pages}` : 'Not started'}
                      </span>
                    </div>
                    <div className="h-2 rounded-full overflow-hidden" style={{ background: 'var(--color-surface)' }}>
                      <div className="h-full rounded-full" style={{ width: `${Math.min(100, (page / selected.total_pages) * 100)}%`, background: r.avatar_color }} />
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="flex flex-col gap-2">
              <Link href="/diary" className="sticker-sm sticker-press flex items-center justify-center w-full h-11 font-extrabold text-white" style={{ background: 'var(--color-primary)' }}>
                Log reading in Diary
              </Link>
              <button
                onClick={() => { const b = selected; setSelected(null); onChallenge(b) }}
                className="sticker-sm sticker-press flex items-center justify-center gap-1.5 w-full h-11 font-extrabold"
                style={{ background: 'var(--color-surface)', color: 'var(--color-text)' }}
              >
                <Star size={15} /> Challenge book…
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
