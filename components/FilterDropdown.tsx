'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Check } from 'lucide-react'

interface Props<T extends string> {
  label: string                            // for screen readers
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
  className?: string                       // sizing of the wrapper; defaults to sharing a row equally
}

// A short list picker styled like the Diary's book picker (BookPickerDropdown).
export default function FilterDropdown<T extends string>({ label, value, options, onChange, className = 'flex-1' }: Props<T>) {
  const [isOpen, setIsOpen] = useState(false)
  const [highlighted, setHighlighted] = useState(-1)
  const [openUp, setOpenUp] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const selected = options.find((o) => o.value === value)

  function open(next: boolean) {
    if (next && ref.current) {
      // Open upward when the list wouldn't fit below (the bottom tabs take ~80px).
      const r = ref.current.getBoundingClientRect()
      const need = Math.min(options.length * 44 + 20, 0.55 * window.innerHeight, 420)
      const below = window.innerHeight - r.bottom - 88
      setOpenUp(below < need && r.top - 60 > below)
    }
    setIsOpen(next)
    setHighlighted(next ? options.findIndex((o) => o.value === value) : -1)
  }

  function pick(v: T) {
    onChange(v)
    open(false)
  }

  useEffect(() => {
    if (!isOpen) return
    function outside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setIsOpen(false)
    }
    document.addEventListener('mousedown', outside)
    return () => document.removeEventListener('mousedown', outside)
  }, [isOpen])

  // Keys are handled on the wrapper so only the focused dropdown responds.
  function onKeyDown(e: React.KeyboardEvent) {
    if (!isOpen) return
    if (e.key === 'Escape' || e.key === 'Tab') open(false)
    else if (e.key === 'ArrowDown') { e.preventDefault(); setHighlighted((i) => Math.min(options.length - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlighted((i) => Math.max(0, i - 1)) }
    else if ((e.key === 'Enter' || e.key === ' ') && highlighted >= 0) { e.preventDefault(); pick(options[highlighted].value) }
  }

  return (
    <div ref={ref} onKeyDown={onKeyDown} className={`relative min-w-0 ${className}`}>
      <button
        type="button"
        onClick={() => open(!isOpen)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={`${label}: ${selected?.label ?? ''}`}
        className="w-full rounded-xl border-2 px-3 font-bold text-sm outline-none flex items-center justify-between gap-2 cursor-pointer"
        style={{
          minHeight: 44,
          borderColor: isOpen ? 'var(--color-primary)' : 'var(--color-surface)',
          background: 'var(--color-card)',
          color: 'var(--color-text)',
          boxShadow: isOpen ? '0 0 0 3px rgba(255, 107, 53, 0.15)' : 'none',
        }}
      >
        <span className="truncate">{selected?.label}</span>
        <ChevronDown size={18} className="flex-shrink-0" style={{ color: 'var(--color-muted)', transition: 'transform 0.2s ease', transform: isOpen ? 'rotate(180deg)' : 'none' }} />
      </button>

      {isOpen && (
        <div
          role="listbox"
          aria-label={label}
          className="absolute left-0 right-0 overflow-y-auto p-1"
          style={{
            ...(openUp ? { bottom: 'calc(100% + 6px)' } : { top: 'calc(100% + 6px)' }),
            maxHeight: 'min(420px, 55dvh)', // fits all 9 genre rows on most phones
            zIndex: 50,
            background: 'var(--color-card)',
            border: '2px solid var(--color-primary)',
            borderRadius: 12,
            boxShadow: '0 12px 32px rgba(0, 0, 0, 0.18)',
          }}
        >
          {options.map((o, i) => (
            <button
              key={o.value}
              type="button"
              role="option"
              aria-selected={o.value === value}
              onClick={() => pick(o.value)}
              onMouseEnter={() => setHighlighted(i)}
              className="w-full flex items-center justify-between gap-2 text-left text-sm font-bold rounded-lg px-2.5 py-2 cursor-pointer"
              style={{ minHeight: 44, background: highlighted === i ? 'var(--color-surface)' : 'transparent' }}
            >
              <span className="leading-tight">{o.label}</span>
              {o.value === value && <Check size={15} className="flex-shrink-0" style={{ color: 'var(--color-primary)' }} />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
