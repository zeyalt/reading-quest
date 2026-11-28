'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { IScannerControls } from '@zxing/browser'
import { CATEGORIES, CATEGORY_COLORS, LANGUAGES, Category, Language } from '@/lib/types'
import { toIsbn13 } from '@/lib/isbn'
import type { IsbnLookup } from '@/app/api/lookup-isbn/route'
import { AlertCircle, Barcode, BookOpen, Camera, CheckCircle2, ChevronLeft, Search } from 'lucide-react'

type Step = 'scan' | 'looking' | 'confirm'

interface Draft {
  isbn: string
  title: string
  author: string
  total_pages: number | ''
  category: Category
  language: Language
  cover_url: string | null
  found: boolean
  existing: { id: string; title: string } | null
}

const fieldCls = 'w-full rounded-xl border-2 px-3 py-2.5 font-semibold text-sm outline-none'
const fieldStyle = { borderColor: 'var(--color-surface)', background: 'var(--color-card)' }

export default function AddIsbnPage() {
  const router = useRouter()
  const videoRef = useRef<HTMLVideoElement>(null)
  const controlsRef = useRef<IScannerControls | null>(null)
  const busyRef = useRef(false)
  const [step, setStep] = useState<Step>('scan')
  const [cameraError, setCameraError] = useState('')
  const [typed, setTyped] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [added, setAdded] = useState<string[]>([])

  const stopCamera = useCallback(() => {
    controlsRef.current?.stop()
    controlsRef.current = null
  }, [])

  const lookup = useCallback(async (raw: string) => {
    const isbn = toIsbn13(raw)
    if (!isbn) { setError('That doesn’t look like a book ISBN. Check the number under the barcode.'); return }
    if (busyRef.current) return
    busyRef.current = true
    stopCamera()
    setError('')
    setStep('looking')
    try {
      const res = await fetch(`/api/lookup-isbn?isbn=${isbn}`)
      const data: IsbnLookup & { error?: string } = await res.json()
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`)
      setDraft({
        isbn: data.isbn,
        title: data.title,
        author: data.author,
        total_pages: data.total_pages ?? '',
        category: data.category,
        language: data.language,
        cover_url: data.cover_url,
        found: data.found,
        existing: data.existing,
      })
      setStep('confirm')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lookup failed. Try again?')
      setStep('scan')
    } finally {
      busyRef.current = false
    }
  }, [stopCamera])

  // Live camera scanning while on the scan step. EAN-13 is the barcode printed
  // on books; zxing works in Safari too, which has no native BarcodeDetector.
  useEffect(() => {
    if (step !== 'scan') return
    let cancelled = false
    ;(async () => {
      try {
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
          import('@zxing/browser'),
          import('@zxing/library'),
        ])
        if (cancelled || !videoRef.current) return
        const hints = new Map([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13]]])
        const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150 })
        const controls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: 'environment' } } },
          videoRef.current,
          (result) => {
            const text = result?.getText()
            if (text && toIsbn13(text)) lookup(text)
          },
        )
        if (cancelled) controls.stop()
        else controlsRef.current = controls
      } catch (err) {
        if (cancelled) return
        const name = err instanceof Error ? err.name : ''
        setCameraError(
          name === 'NotAllowedError'
            ? 'Camera access was blocked. Allow the camera in your browser settings, or type the ISBN below.'
            : 'Couldn’t start the camera on this device. Type the ISBN below instead.',
        )
      }
    })()
    return () => { cancelled = true; stopCamera() }
  }, [step, lookup, stopCamera])

  async function addBook() {
    if (!draft) return
    if (!draft.title.trim()) { setError('Please enter a title.'); return }
    if (draft.total_pages === '' || draft.total_pages <= 0) { setError('Please enter the number of pages.'); return }
    setSaving(true)
    setError('')
    const res = await fetch('/api/books', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: draft.title.trim(),
        author: draft.author.trim() || null,
        total_pages: Number(draft.total_pages),
        category: draft.category,
        language: draft.language,
        cover_color: CATEGORY_COLORS[draft.category],
        isbn: draft.isbn,
      }),
    })
    setSaving(false)
    if (!res.ok) {
      const err = await res.json().catch(() => null)
      setError(err?.error ?? `HTTP ${res.status}`)
      return
    }
    setAdded((a) => [draft.title.trim(), ...a])
    scanNext()
  }

  function scanNext() {
    setDraft(null)
    setTyped('')
    setError('')
    setCameraError('')
    setStep('scan')
  }

  function update(patch: Partial<Draft>) {
    setDraft((d) => (d ? { ...d, ...patch } : d))
  }

  return (
    <div className="p-4 tab-content">
      <div className="flex items-center gap-3 mb-4">
        <button onClick={() => router.back()} className="sticker-press p-2 rounded-xl" style={{ background: 'var(--color-surface)', border: '2px solid var(--ink)', boxShadow: '2px 2px 0 0 var(--ink)' }} aria-label="Go back">
          <ChevronLeft size={20} style={{ color: 'var(--color-text)' }} />
        </button>
        <span className="flex items-center justify-center rounded-xl" style={{ width: 34, height: 34, background: 'var(--candy-sky)', border: '2px solid var(--ink)', boxShadow: '2px 2px 0 0 var(--ink)', color: '#fff' }}>
          <Barcode size={19} />
        </span>
        <h1 className="text-2xl">Scan Barcode</h1>
      </div>

      {added.length > 0 && (
        <div className="rounded-xl p-3 mb-4 flex items-start gap-2 font-bold text-sm" style={{ background: 'var(--success-bg)', color: 'var(--success-fg)' }} role="status">
          <CheckCircle2 size={18} className="flex-shrink-0 mt-0.5" />
          <span>
            Added “{added[0]}”{added.length > 1 && ` · ${added.length} books this session`}
          </span>
        </div>
      )}

      {step === 'scan' && (
        <div className="flex flex-col gap-4">
          <div className="relative overflow-hidden" style={{ borderRadius: 'var(--sticker-radius)', border: '2.5px solid var(--ink)', boxShadow: '3px 4px 0 0 var(--ink)', background: '#111', aspectRatio: '4 / 3' }}>
            <video ref={videoRef} muted playsInline className="absolute inset-0 w-full h-full object-cover" />
            {!cameraError && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div style={{ width: '78%', height: '38%', border: '3px solid #FFC93C', borderRadius: 12, boxShadow: '0 0 0 999px rgba(0,0,0,0.35)' }} />
              </div>
            )}
            {cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center" style={{ color: '#fff' }}>
                <Camera size={30} />
                <p className="font-bold text-sm">{cameraError}</p>
              </div>
            )}
          </div>
          {!cameraError && (
            <p className="text-sm text-center font-bold -mt-1" style={{ color: 'var(--color-muted)' }}>
              Point at the barcode on the back cover. It scans by itself.
            </p>
          )}

          <form
            onSubmit={(e) => { e.preventDefault(); lookup(typed) }}
            className="flex gap-2"
          >
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              inputMode="numeric"
              placeholder="Or type the ISBN"
              aria-label="ISBN"
              className={fieldCls}
              style={fieldStyle}
            />
            <button type="submit" className="sticker-sm sticker-press px-4 font-extrabold text-white flex items-center gap-1.5" style={{ background: 'var(--candy-sky)' }}>
              <Search size={15} /> Find
            </button>
          </form>

          {error && (
            <div className="rounded-xl p-3 font-bold text-sm" style={{ background: 'var(--error-bg)', color: 'var(--error-fg)' }}>{error}</div>
          )}

          <Link href="/books/add-photo" className="text-sm font-extrabold text-center underline" style={{ color: 'var(--color-muted)' }}>
            No barcode? Take a photo instead
          </Link>
          {added.length > 0 && (
            <button onClick={() => router.push('/books')} className="sticker-sm sticker-press py-3 font-extrabold flex items-center justify-center gap-2" style={{ background: 'var(--color-surface)', color: 'var(--color-text)' }}>
              <BookOpen size={16} /> Done, go to library
            </button>
          )}
        </div>
      )}

      {step === 'looking' && (
        <div className="flex flex-col items-center gap-3 py-16">
          <Search size={40} style={{ color: 'var(--candy-sky)' }} />
          <p className="font-extrabold text-lg">Looking up book…</p>
        </div>
      )}

      {step === 'confirm' && draft && (
        <div className="sticker pop p-4" style={{ background: 'var(--color-card)' }}>
          <div className="flex gap-3 mb-3">
            {draft.cover_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={draft.cover_url} alt="" onError={() => update({ cover_url: null })} className="flex-shrink-0 rounded-lg object-cover" style={{ width: 64, height: 92, border: '2px solid var(--ink)' }} />
            ) : (
              <span className="flex-shrink-0 rounded-lg flex items-center justify-center" style={{ width: 64, height: 92, background: CATEGORY_COLORS[draft.category], border: '2px solid var(--ink)', color: '#fff' }}>
                <BookOpen size={24} />
              </span>
            )}
            <div className="min-w-0">
              <p className="text-xs font-extrabold" style={{ color: 'var(--color-muted)' }}>ISBN {draft.isbn}</p>
              {!draft.found && (
                <p className="text-sm font-bold mt-1">This book isn’t in the online catalogues. Please fill in the details.</p>
              )}
              {draft.found && draft.total_pages === '' && (
                <p className="text-sm font-bold mt-1">Found it, but the page count is missing. Please add it.</p>
              )}
            </div>
          </div>

          {draft.existing && (
            <div className="rounded-xl p-3 mb-3 flex items-start gap-2 text-sm font-bold" style={{ background: 'color-mix(in srgb, var(--candy-sun) 26%, transparent)', color: 'var(--candy-sun-ink)' }}>
              <AlertCircle size={16} className="flex-shrink-0 mt-0.5" />
              <span>“{draft.existing.title}” is already in the library.</span>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <input value={draft.title} onChange={(e) => update({ title: e.target.value })} placeholder="Title *" aria-label="Title" className={fieldCls} style={fieldStyle} />
            <input value={draft.author} onChange={(e) => update({ author: e.target.value })} placeholder="Author" aria-label="Author" className={fieldCls} style={fieldStyle} />
            <div className="flex gap-2">
              <input
                type="number"
                inputMode="numeric"
                value={draft.total_pages}
                onChange={(e) => update({ total_pages: parseInt(e.target.value) || '' })}
                placeholder="Pages *"
                aria-label="Total pages"
                className={fieldCls}
                style={{ ...fieldStyle, borderColor: draft.total_pages === '' ? 'var(--error-fg)' : fieldStyle.borderColor }}
              />
              <select value={draft.language} onChange={(e) => update({ language: e.target.value as Language })} aria-label="Language" className={fieldCls} style={fieldStyle}>
                {LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </div>
            <select value={draft.category} onChange={(e) => update({ category: e.target.value as Category })} aria-label="Category" className={fieldCls} style={fieldStyle}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          {error && (
            <div className="rounded-xl p-3 mt-3 font-bold text-sm" style={{ background: 'var(--error-bg)', color: 'var(--error-fg)' }}>{error}</div>
          )}

          <div className="flex gap-2 mt-4">
            <button
              onClick={addBook}
              disabled={saving || !!draft.existing}
              className="sticker sticker-press flex-[2] py-3 font-extrabold text-white disabled:opacity-50"
              style={{ background: 'var(--candy-teal)' }}
            >
              {saving ? 'Adding…' : 'Add & scan next'}
            </button>
            <button onClick={scanNext} className="sticker-sm sticker-press flex-1 py-3 font-extrabold" style={{ background: 'var(--color-surface)', color: 'var(--color-text)' }}>
              {draft.existing ? 'Scan next' : 'Skip'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
