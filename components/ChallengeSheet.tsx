'use client'

import { useState } from 'react'
import { Star, X } from 'lucide-react'
import PinPad from '@/components/PinPad'
import type { Book, BookChallenge, User } from '@/lib/types'

export type ChallengeChange = BookChallenge & { challenge: boolean }

// Saves tag changes. The PIN was just verified by the PinPad and is checked
// again on the server.
export async function saveChallenges(changes: ChallengeChange[], pin: string): Promise<string | null> {
  const res = await fetch('/api/challenges', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin, changes }),
  })
  if (res.ok) return null
  return (await res.json().catch(() => null))?.error ?? `HTTP ${res.status}`
}

// Choose which readers a book is a challenge for (a book can be hard for one
// child and easy for another). Used when adding a book; saving needs the PIN.
export function ChallengeChips({ readers, selected, onChange }: { readers: User[]; selected: string[]; onChange: (ids: string[]) => void }) {
  if (readers.length === 0) return null
  return (
    <div>
      <p className="text-xs font-extrabold mb-1.5" style={{ color: 'var(--color-muted)' }}>
        <Star size={11} className="inline -mt-0.5" /> Challenge book for… <span className="font-semibold">(parent PIN to confirm)</span>
      </p>
      <div className="flex flex-wrap gap-2">
        {readers.map((r) => {
          const on = selected.includes(r.id)
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => onChange(on ? selected.filter((id) => id !== r.id) : [...selected, r.id])}
              aria-pressed={on}
              className="flex items-center gap-1.5 rounded-full px-3 text-sm font-extrabold"
              style={{
                minHeight: 44,
                background: on ? 'var(--candy-orange)' : 'var(--color-card)',
                color: on ? '#FFFFFF' : 'var(--color-text)',
                border: `2px solid ${on ? 'var(--ink)' : 'var(--color-surface)'}`,
              }}
            >
              {r.avatar_emoji} {r.name} {on && '★'}
            </button>
          )
        })}
      </div>
    </div>
  )
}

// A book's challenge tags, one switch per reader. Saving asks for the parent PIN.
export default function ChallengeSheet({ book, readers, challenges, onClose, onSaved }: {
  book: Book
  readers: User[]
  challenges: BookChallenge[]
  onClose: () => void
  onSaved: (changes: ChallengeChange[]) => void
}) {
  const initial = new Set(challenges.filter((c) => c.book_id === book.id).map((c) => c.user_id))
  const [picked, setPicked] = useState<Set<string>>(new Set(initial))
  const [askPin, setAskPin] = useState(false)
  const [error, setError] = useState('')

  const changes: ChallengeChange[] = readers
    .filter((r) => picked.has(r.id) !== initial.has(r.id))
    .map((r) => ({ user_id: r.id, book_id: book.id, challenge: picked.has(r.id) }))

  async function confirm(pin: string) {
    setAskPin(false)
    const err = await saveChallenges(changes, pin)
    if (err) { setError(err); return }
    onSaved(changes)
  }

  return (
    <div className="fixed inset-0 z-[55] flex items-end justify-center" style={{ background: 'rgba(0,0,0,0.45)' }} onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Challenge book: ${book.title}`}
        tabIndex={-1}
        ref={(el) => { if (el && !el.contains(document.activeElement)) el.focus() }}
        onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[480px] max-h-[85dvh] overflow-y-auto p-5 outline-none"
        style={{ background: 'var(--color-card)', borderTop: '3px solid var(--ink)', borderRadius: '24px 24px 0 0' }}
      >
        <div className="flex items-start gap-2 mb-1">
          <div className="flex-1 min-w-0">
            <h2 className="text-lg leading-tight">★ Challenge book</h2>
            <p className="text-sm font-bold leading-snug">{book.title}</p>
          </div>
          <button onClick={onClose} className="w-11 h-11 -mt-1 flex items-center justify-center rounded-xl flex-shrink-0" aria-label="Close">
            <X size={18} color="var(--color-muted)" />
          </button>
        </div>
        <p className="text-xs mb-4" style={{ color: 'var(--color-muted)' }}>
          Pages read in a challenge book earn extra points, even if the book isn&apos;t finished. Choose who it&apos;s a stretch for. It applies to pages read from now on.
        </p>

        <div className="flex flex-col gap-2 mb-4">
          {readers.map((r) => {
            const on = picked.has(r.id)
            return (
              <button
                key={r.id}
                onClick={() => setPicked((prev) => { const n = new Set(prev); if (on) n.delete(r.id); else n.add(r.id); return n })}
                aria-pressed={on}
                className="flex items-center justify-between gap-2 rounded-xl px-3 text-sm font-extrabold"
                style={{ minHeight: 48, background: on ? 'color-mix(in srgb, var(--candy-orange) 16%, var(--color-card))' : 'var(--color-bg)', border: `2px solid ${on ? 'var(--candy-orange)' : 'var(--color-surface)'}` }}
              >
                <span>{r.avatar_emoji} {r.name}</span>
                <span className="flex items-center gap-1" style={{ color: on ? 'var(--candy-orange-ink)' : 'var(--color-muted)' }}>
                  <Star size={15} fill={on ? 'currentColor' : 'none'} /> {on ? 'Challenge' : 'Not a challenge'}
                </span>
              </button>
            )
          })}
        </div>

        {error && <p className="text-sm font-bold mb-3" style={{ color: 'var(--error-fg)' }}>{error}</p>}

        <button
          onClick={() => { setError(''); setAskPin(true) }}
          disabled={changes.length === 0}
          className="sticker-sm sticker-press w-full h-12 font-extrabold text-white disabled:opacity-40"
          style={{ background: 'var(--candy-grape)' }}
        >
          {changes.length === 0 ? 'No changes yet' : 'Save with parent PIN'}
        </button>
      </div>

      {askPin && (
        <PinPad
          title="Parent PIN needed"
          subtitle="Confirm the challenge book change."
          onSuccess={confirm}
          onClose={() => setAskPin(false)}
        />
      )}
    </div>
  )
}
