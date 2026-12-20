'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CATEGORIES, CATEGORY_COLORS, LANGUAGES, Category, Language, User } from '@/lib/types'
import { toIsbn13 } from '@/lib/isbn'
import FilterDropdown from '@/components/FilterDropdown'
import PinPad from '@/components/PinPad'
import { ChallengeChips, saveChallenges } from '@/components/ChallengeSheet'
import type { IsbnLookup } from '@/app/api/lookup-isbn/route'
import { AlertCircle, Barcode, BookOpen, Camera, CheckCircle2, ChevronLeft, Flashlight, Search } from 'lucide-react'

type Step = 'scan' | 'looking' | 'confirm'

// Camera features some phones expose but the DOM types don't list yet.
type CameraCaps = MediaTrackCapabilities & {
  zoom?: { min: number; max: number }
  torch?: boolean
  focusMode?: string[]
}

// The guide box is 78% x 38% of the preview; decode a slightly larger area so
// the barcode doesn't have to sit perfectly inside it.
const CROP_W = 0.9
const CROP_H = 0.55

async function applyZoom(track: MediaStreamTrack, zoom: number): Promise<boolean> {
  return track
    .applyConstraints({ advanced: [{ zoom } as MediaTrackConstraintSet] })
    .then(() => true)
    .catch(() => false)
}

// Copy the part of the frame under the guide box into `canvas`. The preview
// uses object-fit: cover, so work out which part of the frame is visible first.
function cropGuideArea(video: HTMLVideoElement, canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D): boolean {
  const vw = video.videoWidth
  const vh = video.videoHeight
  const bw = video.clientWidth
  const bh = video.clientHeight
  if (!vw || !vh || !bw || !bh) return false
  const scale = Math.max(bw / vw, bh / vh)
  const visW = bw / scale
  const visH = bh / scale
  const sw = visW * CROP_W
  const sh = visH * CROP_H
  const sx = (vw - sw) / 2
  const sy = (vh - sh) / 2
  // Keep full detail, but cap the size so each attempt stays fast.
  const out = Math.min(1, 1280 / sw)
  canvas.width = Math.round(sw * out)
  canvas.height = Math.round(sh * out)
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
  return true
}

type Decoder = (canvas: HTMLCanvasElement) => Promise<string | null>

// Native BarcodeDetector where it supports EAN-13 (Chrome on Android), else zxing.
async function makeDecoder(): Promise<Decoder> {
  const BD = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector
  if (BD) {
    const formats = await BD.getSupportedFormats().catch(() => [] as string[])
    if (formats.includes('ean_13')) {
      const detector = new BD({ formats: ['ean_13'] })
      return async (c) => (await detector.detect(c).catch(() => []))[0]?.rawValue ?? null
    }
  }
  const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
    import('@zxing/browser'),
    import('@zxing/library'),
  ])
  const hints = new Map<number, unknown>([
    [DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13]],
    [DecodeHintType.TRY_HARDER, true],
  ])
  const reader = new BrowserMultiFormatReader(hints as Map<never, unknown>)
  return async (c) => {
    try { return reader.decodeFromCanvas(c).getText() } catch { return null }
  }
}

interface BarcodeDetectorCtor {
  new (opts: { formats: string[] }): { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]> }
  getSupportedFormats(): Promise<string[]>
}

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
  const streamRef = useRef<MediaStream | null>(null)
  const busyRef = useRef(false)
  const [zoomLevels, setZoomLevels] = useState<number[]>([])
  const [zoom, setZoom] = useState(1)
  const [torchSupported, setTorchSupported] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const [step, setStep] = useState<Step>('scan')
  const [cameraError, setCameraError] = useState('')
  const [typed, setTyped] = useState('')
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [added, setAdded] = useState<string[]>([])
  const [readers, setReaders] = useState<User[]>([])
  const [challengeFor, setChallengeFor] = useState<string[]>([])
  const [askPin, setAskPin] = useState(false)

  useEffect(() => {
    fetch('/api/users').then((r) => (r.ok ? r.json() : [])).then(setReaders).catch(() => {})
  }, [])

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setZoomLevels([])
    setTorchSupported(false)
    setTorchOn(false)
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

  // Live camera scanning while on the scan step.
  //  - Ask for HD: the default 640x480 feed leaves too few pixels per bar.
  //  - Continuous focus, and zoom where supported: iPhones can't focus closer
  //    than ~15 cm, so holding the book back and zooming in gives a sharp image.
  //  - Decode only the area under the yellow guide box, at full resolution.
  //  - Chrome on Android has a native BarcodeDetector; Safari uses zxing.
  useEffect(() => {
    if (step !== 'scan') return
    let cancelled = false
    let timer = 0
    ;(async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        })
        const video = videoRef.current
        // Left the screen while the camera was starting: stop this stream only,
        // so a newer one held in streamRef isn't touched or orphaned.
        if (cancelled || !video) { stream.getTracks().forEach((t) => t.stop()); return }
        streamRef.current = stream
        video.srcObject = stream
        await video.play()

        const track = stream.getVideoTracks()[0]
        const caps = (track.getCapabilities?.() ?? {}) as CameraCaps
        if (caps.focusMode?.includes('continuous')) {
          await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {})
        }
        setTorchSupported(!!caps.torch)
        if (caps.zoom && caps.zoom.max > 1) {
          const levels = [1, 2, 3].filter((z) => z >= caps.zoom!.min && z <= caps.zoom!.max)
          setZoomLevels(levels)
          // Start at 2x where possible, so the book is held far enough back to focus.
          const start = levels.includes(2) ? 2 : levels[0]
          await applyZoom(track, start)
          setZoom(start)
        }

        const decode = await makeDecoder()
        const canvas = document.createElement('canvas')
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) throw new Error('Canvas not supported')

        const tick = async () => {
          if (cancelled) return
          if (video.readyState >= 2 && !busyRef.current && cropGuideArea(video, canvas, ctx)) {
            const text = await decode(canvas)
            if (cancelled) return
            if (text && toIsbn13(text)) { lookup(text); return }
          }
          timer = window.setTimeout(tick, 120)
        }
        tick()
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
    return () => { cancelled = true; window.clearTimeout(timer); stopCamera() }
  }, [step, lookup, stopCamera])

  async function pickZoom(z: number) {
    const track = streamRef.current?.getVideoTracks()[0]
    if (track && (await applyZoom(track, z))) setZoom(z)
  }

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0]
    if (!track) return
    const next = !torchOn
    await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] }).then(() => setTorchOn(next)).catch(() => {})
  }

  // Tagging a challenge needs the parent PIN, so ask for it before adding.
  function startAdd() {
    if (!draft) return
    if (!draft.title.trim()) { setError('Please enter a title.'); return }
    if (draft.total_pages === '' || draft.total_pages <= 0) { setError('Please enter the number of pages.'); return }
    if (challengeFor.length > 0) setAskPin(true)
    else addBook()
  }

  async function addBook(pin?: string) {
    if (!draft) return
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
    if (pin && challengeFor.length > 0) {
      const created = await res.json().catch(() => null)
      const err = created?.id ? await saveChallenges(challengeFor.map((user_id) => ({ user_id, book_id: created.id, challenge: true })), pin) : 'no book id'
      if (err) setError(`Book added, but the challenge tag didn't save: ${err}`)
    }
    setAdded((a) => [draft.title.trim() + (challengeFor.length > 0 ? ' ★' : ''), ...a])
    scanNext()
  }

  function scanNext() {
    setDraft(null)
    setChallengeFor([])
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
            {!cameraError && (zoomLevels.length > 1 || torchSupported) && (
              <div className="absolute bottom-2 left-0 right-0 flex justify-center gap-2">
                {zoomLevels.length > 1 && zoomLevels.map((z) => (
                  <button
                    key={z}
                    onClick={() => pickZoom(z)}
                    aria-pressed={zoom === z}
                    aria-label={`Zoom ${z}x`}
                    className="rounded-full font-extrabold text-sm"
                    style={{ minWidth: 44, height: 44, background: zoom === z ? '#FFC93C' : 'rgba(0,0,0,0.55)', color: zoom === z ? '#1A1A1A' : '#fff', border: '2px solid rgba(255,255,255,0.7)' }}
                  >
                    {z}×
                  </button>
                ))}
                {torchSupported && (
                  <button
                    onClick={toggleTorch}
                    aria-pressed={torchOn}
                    aria-label="Torch"
                    className="rounded-full flex items-center justify-center"
                    style={{ width: 44, height: 44, background: torchOn ? '#FFC93C' : 'rgba(0,0,0,0.55)', color: torchOn ? '#1A1A1A' : '#fff', border: '2px solid rgba(255,255,255,0.7)' }}
                  >
                    <Flashlight size={18} />
                  </button>
                )}
              </div>
            )}
          </div>
          {!cameraError && (
            <p className="text-sm text-center font-bold -mt-1" style={{ color: 'var(--color-muted)' }}>
              Fill the yellow box with the barcode, about a hand’s length away. It scans by itself.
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
                className={`${fieldCls} min-w-0 flex-1`}
                style={{ ...fieldStyle, borderColor: draft.total_pages === '' ? 'var(--error-fg)' : fieldStyle.borderColor }}
              />
              <FilterDropdown<Language>
                label="Language"
                value={draft.language}
                onChange={(language) => update({ language })}
                options={LANGUAGES.map((l) => ({ value: l, label: l }))}
              />
            </div>
            <div className="flex">
              <FilterDropdown<Category>
                label="Category"
                value={draft.category}
                onChange={(category) => update({ category })}
                options={CATEGORIES.map((c) => ({ value: c, label: c }))}
              />
            </div>
          </div>

          <div className="mt-3">
            <ChallengeChips readers={readers} selected={challengeFor} onChange={setChallengeFor} />
          </div>

          {error && (
            <div className="rounded-xl p-3 mt-3 font-bold text-sm" style={{ background: 'var(--error-bg)', color: 'var(--error-fg)' }}>{error}</div>
          )}

          <div className="flex gap-2 mt-4">
            <button
              onClick={startAdd}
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
      {askPin && (
        <PinPad
          title="Parent PIN needed"
          subtitle="Confirm this as a challenge book."
          onSuccess={(pin) => { setAskPin(false); addBook(pin) }}
          onClose={() => setAskPin(false)}
        />
      )}
    </div>
  )
}
