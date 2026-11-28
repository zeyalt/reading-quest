'use client'

import { useState, useRef, useEffect } from 'react'
import { ChevronDown, Search } from 'lucide-react'
import type { Book } from '@/lib/types'

interface BookOption {
  book: Book
  prevPage: number
}

interface BookPickerDropdownProps {
  options: BookOption[]
  value: string
  onChange: (bookId: string) => void
  placeholder?: string
}

export default function BookPickerDropdown({
  options,
  value,
  onChange,
  placeholder = 'Pick a book…',
}: BookPickerDropdownProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const [query, setQuery] = useState('')
  const dropdownRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const selectedOption = options.find((opt) => opt.book.id === value)
  const selectedBook = selectedOption?.book

  // Filter by title or author. Order is kept, so recently read books stay on top.
  const q = query.trim().toLowerCase()
  const visible = q
    ? options.filter((o) => o.book.title.toLowerCase().includes(q) || (o.book.author ?? '').toLowerCase().includes(q))
    : options

  function open(next: boolean) {
    setIsOpen(next)
    setQuery('')
    setHighlightedIndex(-1)
  }

  // Focus the search box on open, but only with a mouse/keyboard: on a phone
  // the keyboard would cover the list, and the book you want is usually on top.
  useEffect(() => {
    if (isOpen && window.matchMedia('(pointer: fine)').matches) searchRef.current?.focus()
  }, [isOpen])

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        open(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (!isOpen) return
      switch (e.key) {
        case 'Escape':
          open(false)
          break
        case 'ArrowDown':
          e.preventDefault()
          setHighlightedIndex((prev) => (prev < visible.length - 1 ? prev + 1 : prev))
          break
        case 'ArrowUp':
          e.preventDefault()
          setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : -1))
          break
        case 'Enter': {
          e.preventDefault()
          // Enter with one match picks it, so typing a few letters is enough.
          const pick = highlightedIndex >= 0 ? visible[highlightedIndex] : visible.length === 1 ? visible[0] : null
          if (pick) {
            onChange(pick.book.id)
            open(false)
          }
          break
        }
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, highlightedIndex, visible, onChange])

  const getProgressPercent = (option: BookOption) => {
    return Math.round((option.prevPage / option.book.total_pages) * 100)
  }

  return (
    <div ref={dropdownRef} style={{ position: 'relative', width: '100%' }}>
      <button
        onClick={() => open(!isOpen)}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className="w-full rounded-lg border-2 px-3 py-2 font-bold text-sm outline-none flex items-center justify-between gap-2 cursor-pointer transition-all"
        style={{
          borderColor: isOpen ? 'var(--color-primary)' : 'var(--color-surface)',
          background: 'var(--color-card)',
          color: 'var(--color-text)',
          boxShadow: isOpen ? '0 0 0 3px rgba(255, 107, 53, 0.15)' : 'none',
        }}
      >
        <span className="flex-1 text-left font-bold text-sm" style={{ color: 'var(--color-text)', opacity: selectedBook ? 1 : 0.5 }}>
          {selectedBook ? selectedBook.title : placeholder}
        </span>
        <ChevronDown
          size={18}
          style={{
            color: 'var(--color-muted)',
            transition: 'transform 0.3s ease',
            transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
            flexShrink: 0,
          }}
        />
      </button>

      {isOpen && (
        <div
          role="listbox"
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            left: 0,
            right: 0,
            background: 'var(--color-card)',
            border: '2px solid var(--color-primary)',
            borderRadius: 12,
            boxShadow: 'var(--color-shadow), 0 12px 32px rgba(0, 0, 0, 0.1)',
            zIndex: 50,
            maxHeight: 380,
            overflowY: 'auto',
            padding: 4,
            animation: 'bookPickerSlideDown 0.2s ease',
          }}
        >
          <style>{`
            @keyframes bookPickerSlideDown {
              from { opacity: 0; transform: translateY(-8px); }
              to { opacity: 1; transform: translateY(0); }
            }
          `}</style>
          <div style={{ position: 'sticky', top: -4, margin: -4, marginBottom: 4, padding: 6, background: 'var(--color-card)', zIndex: 1 }}>
            <div className="flex items-center gap-2 rounded-lg px-3" style={{ background: 'var(--color-bg)', border: '2px solid var(--color-surface)', minHeight: 44 }}>
              <Search size={16} style={{ color: 'var(--color-muted)', flexShrink: 0 }} />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(e) => { setQuery(e.target.value); setHighlightedIndex(-1) }}
                placeholder={`Search ${options.length} books…`}
                aria-label="Search books"
                className="flex-1 min-w-0 bg-transparent outline-none font-bold"
                style={{ fontSize: 16, color: 'var(--color-text)' }}
              />
            </div>
          </div>
          {visible.length === 0 && (
            <p style={{ padding: '14px 10px', fontSize: 13, fontWeight: 700, color: 'var(--color-muted)', textAlign: 'center' }}>
              No books match “{query.trim()}”.
            </p>
          )}
          {visible.map((option, idx) => {
            const progressPercent = getProgressPercent(option)
            const isHighlighted = highlightedIndex === idx
            return (
              <div
                key={option.book.id}
                role="option"
                aria-selected={value === option.book.id}
                onClick={() => {
                  onChange(option.book.id)
                  open(false)
                }}
                onMouseEnter={() => setHighlightedIndex(idx)}
                style={{
                  padding: '10px 10px',
                  cursor: 'pointer',
                  borderRadius: 8,
                  transition: 'background 0.15s ease',
                  userSelect: 'none',
                  background: isHighlighted ? 'var(--color-surface)' : 'transparent',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
                  <div
                    style={{
                      fontSize: 14,
                      fontWeight: 700,
                      color: 'var(--color-text)',
                      lineHeight: 1.3,
                      flex: 1,
                      fontFamily: 'inherit',
                    }}
                  >
                    {option.book.title}
                  </div>
                  {option.book.language && (
                    <div
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        color: 'var(--color-muted)',
                        textTransform: 'uppercase',
                        letterSpacing: '0.5px',
                        flexShrink: 0,
                        fontFamily: 'inherit',
                      }}
                    >
                      {option.book.language}
                    </div>
                  )}
                </div>
                <div
                  style={{
                    width: '100%',
                    height: 4,
                    background: 'var(--color-surface)',
                    borderRadius: 2,
                    overflow: 'hidden',
                    marginBottom: 6,
                  }}
                >
                  <div
                    style={{
                      height: '100%',
                      width: `${progressPercent}%`,
                      background: 'linear-gradient(90deg, #00C9A7 0%, #4FD9C4 100%)',
                      borderRadius: 2,
                      transition: 'width 0.3s ease',
                    }}
                  />
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    fontSize: 11,
                    color: 'var(--color-muted)',
                    fontFamily: 'inherit',
                    fontWeight: 600,
                  }}
                >
                  <span>
                    p.{option.prevPage} / {option.book.total_pages}
                  </span>
                  <span>{progressPercent}% read</span>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
