'use client'

import { useMemo, useState } from 'react'
import { Plus, Trash2, Check, Loader2, Lock } from 'lucide-react'
import type { Book, PointsTransaction, ReadingLog } from '@/lib/types'
import CategoryIcon from '@/components/CategoryIcon'
import BookPickerDropdown from '@/components/BookPickerDropdown'
import PinPad from '@/components/PinPad'
import Toast from '@/components/Toast'

// Yesterday (YYYY-MM-DD) on the device clock. Logging anything older needs the
// parent PIN, so back-filled days can't quietly mint streak points.
function yesterdayLocal(): string {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

interface Props {
  userId: string
  date: string                  // YYYY-MM-DD; the date being logged against
  books: Book[]                 // user's active books (any language)
  logs: ReadingLog[]            // ALL the user's logs; used to compute deltas
  onChanged: () => void         // called after any successful add/edit/delete so parent can refetch
}

// One block for logging reading against a single date. Used inline on the
// home page (date = today) and inside a modal on the schedule diary (date =
// any past date). Treats `reading_log.current_page` as the source of truth
// and displays the implied "pages read on this date" delta.
export default function DateLogPanel({ userId, date, books, logs, onChanged }: Props) {
  const [addBookId, setAddBookId] = useState<string>('')
  const [addPage, setAddPage] = useState<string>('')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string>('')
  // Past-date gate: once a parent unlocks a date it stays unlocked until the
  // panel moves to another date. `pending` is the action waiting on the PIN.
  const needsPin = date < yesterdayLocal()
  const [unlockedDate, setUnlockedDate] = useState<string | null>(null)
  const unlocked = unlockedDate === date
  const [pending, setPending] = useState<(() => void) | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  function guarded(action: () => void) {
    if (needsPin && !unlocked) setPending(() => action)
    else action()
  }

  function celebrate(awarded: PointsTransaction[] | undefined) {
    if (!awarded?.length) return
    const total = awarded.reduce((s, t) => s + t.amount, 0)
    setToast(`+${total} ⭐ ${awarded.map((t) => t.description).join(' · ')}`)
  }

  // ---------------- Build per-book state for this date ------------------
  // For each book we know:
  //   - logForDate:  the (book, date) reading_log row, if any
  //   - prevPage:    the latest current_page strictly before `date` (for delta)
  type Row = {
    book: Book
    logId?: string
    currentPage: number | null
    prevPage: number
    deltaPages: number
  }

  const rows: Row[] = useMemo(() => {
    return books.map((book) => {
      const bookLogs = logs.filter((l) => l.book_id === book.id).sort((a, b) => a.date.localeCompare(b.date))
      const logForDate = bookLogs.find((l) => l.date === date)
      const prevLog = [...bookLogs].reverse().find((l) => l.date < date)
      const prevPage = prevLog?.current_page ?? 0
      const currentPage = logForDate?.current_page ?? null
      return {
        book,
        logId: logForDate?.id,
        currentPage,
        prevPage,
        deltaPages: currentPage == null ? 0 : Math.max(0, currentPage - prevPage),
      }
    })
  }, [books, logs, date])

  const existing = rows.filter((r) => r.currentPage != null)
  const eligibleForAdd = rows.filter((r) => r.currentPage == null)

  // Build options for the dropdown. Sort the most recently-updated books to the
  // top so the book someone last read is the first thing they see when logging.
  // "Updated" = the latest reading-log timestamp for the book; books never
  // logged fall back to when they were added (both are ISO timestamps, so they
  // compare directly). Newest first.
  const lastActivity = (bookId: string, createdAt: string): string => {
    let latest = ''
    for (const l of logs) {
      if (l.book_id === bookId && l.logged_at > latest) latest = l.logged_at
    }
    return latest || createdAt
  }
  const bookPickerOptions = [...eligibleForAdd]
    .sort((a, b) =>
      lastActivity(b.book.id, b.book.created_at).localeCompare(
        lastActivity(a.book.id, a.book.created_at),
      ),
    )
    .map((r) => ({
      book: r.book,
      prevPage: r.prevPage,
    }))

  // ---------------------------- Mutations ----------------------------
  async function upsertLog(bookId: string, currentPage: number) {
    setBusy(bookId)
    setError('')
    const res = await fetch('/api/reading-log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, book_id: bookId, current_page: currentPage, date }),
    })
    setBusy(null)
    if (!res.ok) {
      const e = await res.json().catch(() => null)
      setError(e?.error ?? 'Save failed')
      return
    }
    celebrate((await res.json().catch(() => null))?.awarded)
    onChanged()
  }

  async function deleteLog(bookId: string) {
    if (!confirm('Remove this log entry? Points it earned will be removed too.')) return
    setBusy(bookId)
    setError('')
    const res = await fetch('/api/reading-log', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: userId, book_id: bookId, date }),
    })
    setBusy(null)
    if (!res.ok) {
      const e = await res.json().catch(() => null)
      setError(e?.error ?? 'Delete failed')
      return
    }
    const body = await res.json().catch(() => null)
    if (body?.removed > 0) setToast(`−${body.removed} ⭐ points removed with this entry`)
    else celebrate(body?.awarded)
    onChanged()
  }

  async function handleAdd() {
    if (!addBookId) { setError('Pick a book.'); return }
    const book = books.find((b) => b.id === addBookId)
    if (!book) return
    const page = parseInt(addPage)
    if (!Number.isFinite(page) || page < 0 || page > book.total_pages) {
      setError(`Page must be 0–${book.total_pages}.`)
      return
    }
    guarded(async () => {
      await upsertLog(addBookId, page)
      setAddBookId('')
      setAddPage('')
    })
  }

  // ----------------------------- UI ----------------------------------

  return (
    <div className="flex flex-col gap-3">
      {needsPin && !unlocked && (
        <p className="flex items-center gap-1.5 text-[11px] font-bold" style={{ color: 'var(--color-muted)' }}>
          <Lock size={12} /> Changing older days needs a parent PIN.
        </p>
      )}
      {existing.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--color-muted)' }}>
          No reading logged yet for this day.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {existing.map((row) => (
            <ExistingLogRow
              key={row.book.id}
              row={row}
              busy={busy === row.book.id}
              onSave={(p) => guarded(() => upsertLog(row.book.id, p))}
              onDelete={() => guarded(() => deleteLog(row.book.id))}
            />
          ))}
        </div>
      )}

      {/* Add new log */}
      {eligibleForAdd.length > 0 && (
        <div className="rounded-xl p-3 flex flex-col gap-2" style={{ background: 'var(--color-bg)', border: '1.5px dashed #FFD93D' }}>
          <p className="text-xs font-bold" style={{ color: 'var(--color-muted)' }}>
            {existing.length === 0 ? 'Log a book' : '+ Add another book'}
          </p>
          <BookPickerDropdown
            options={bookPickerOptions}
            value={addBookId}
            onChange={setAddBookId}
            placeholder="Pick a book…"
          />
          <div className="flex items-center gap-2">
            <input
              type="number"
              inputMode="numeric"
              placeholder="Page reached"
              min={0}
              value={addPage}
              onChange={(e) => setAddPage(e.target.value)}
              className="flex-1 rounded-lg border-2 px-3 py-2 font-bold text-sm outline-none"
              style={{ borderColor: 'var(--color-surface)', background: 'var(--color-card)' }}
            />
            <button
              onClick={handleAdd}
              disabled={!addBookId || !addPage || busy === addBookId}
              className="flex items-center gap-1 px-3 py-2 rounded-lg font-bold text-sm text-white disabled:opacity-50"
              style={{ background: 'var(--color-primary)' }}
            >
              {busy === addBookId ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
              Log
            </button>
          </div>
        </div>
      )}

      {error && (
        <p className="text-xs font-bold" style={{ color: '#EE4266' }}>{error}</p>
      )}

      {pending && (
        <PinPad
          title="Parent PIN needed"
          subtitle="Changing a day older than yesterday."
          onSuccess={() => { setUnlockedDate(date); const a = pending; setPending(null); a() }}
          onClose={() => setPending(null)}
        />
      )}
      {toast && <Toast message={toast} onDismiss={() => setToast(null)} />}
    </div>
  )
}

// One existing log row: editable page input, derived delta hint, delete button.
function ExistingLogRow({
  row,
  busy,
  onSave,
  onDelete,
}: {
  row: { book: Book; currentPage: number | null; prevPage: number; deltaPages: number }
  busy: boolean
  onSave: (page: number) => void
  onDelete: () => void
}) {
  const [draft, setDraft] = useState<string>(String(row.currentPage ?? ''))
  const dirty = draft !== String(row.currentPage ?? '')

  function commit() {
    if (!dirty) return
    const p = parseInt(draft)
    if (!Number.isFinite(p) || p < 0 || p > row.book.total_pages) {
      setDraft(String(row.currentPage ?? ''))
      return
    }
    onSave(p)
  }

  return (
    <div className="flex items-start gap-2 rounded-xl px-3 py-2" style={{ background: 'var(--color-card)', border: '1.5px solid var(--color-surface)' }}>
      <CategoryIcon category={row.book.category} size={12} containerSize={26} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold leading-snug">{row.book.title}</p>
        <p className="text-[10px]" style={{ color: 'var(--color-muted)' }}>
          {row.deltaPages > 0 ? `+${row.deltaPages} pages from p.${row.prevPage}` : `no change from p.${row.prevPage}`}
        </p>
      </div>
      <div className="flex items-center gap-1">
        <span className="text-[10px] font-bold" style={{ color: 'var(--color-muted)' }}>p.</span>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={row.book.total_pages}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
          className="w-16 rounded-lg border-2 px-2 py-1 font-bold text-sm text-center outline-none"
          style={{
            color: 'var(--color-text)',
            borderColor: dirty ? 'var(--color-primary)' : 'var(--color-surface)',
            background: dirty ? 'var(--color-bg)' : 'var(--color-card)',
          }}
        />
        {busy ? (
          <Loader2 size={14} className="animate-spin" style={{ color: 'var(--color-primary)' }} />
        ) : (
          <button
            onClick={commit}
            disabled={!dirty}
            className="w-7 h-7 flex items-center justify-center rounded-lg transition-colors"
            style={{
              background: dirty ? 'var(--color-primary)' : 'var(--color-surface)',
              opacity: dirty ? 1 : 0.4,
            }}
            aria-label="Confirm page number"
          >
            <Check size={14} color={dirty ? '#fff' : 'var(--color-muted)'} />
          </button>
        )}
        <button
          onClick={onDelete}
          className="w-7 h-7 flex items-center justify-center rounded-lg"
          style={{ background: 'var(--color-surface)' }}
          aria-label="Delete log"
        >
          <Trash2 size={12} color="var(--color-muted)" />
        </button>
      </div>
    </div>
  )
}
