// ISBN helpers. Everything is stored and compared as ISBN-13.

/** Returns the ISBN-13 for a typed or scanned ISBN-10/13, or null if invalid. */
export function toIsbn13(raw: string): string | null {
  const s = raw.replace(/[^0-9Xx]/g, '').toUpperCase()

  if (s.length === 13 && /^\d{13}$/.test(s)) {
    if (!s.startsWith('978') && !s.startsWith('979')) return null
    const sum = [...s.slice(0, 12)].reduce((acc, d, i) => acc + Number(d) * (i % 2 ? 3 : 1), 0)
    return (10 - (sum % 10)) % 10 === Number(s[12]) ? s : null
  }

  if (s.length === 10 && /^\d{9}[\dX]$/.test(s)) {
    const sum = [...s].reduce((acc, c, i) => acc + (c === 'X' ? 10 : Number(c)) * (10 - i), 0)
    if (sum % 11 !== 0) return null
    const core = '978' + s.slice(0, 9)
    const sum13 = [...core].reduce((acc, d, i) => acc + Number(d) * (i % 2 ? 3 : 1), 0)
    return core + ((10 - (sum13 % 10)) % 10)
  }

  return null
}

/** The ISBN-10 form of a 978- ISBN-13 (some catalogues only index ISBN-10). */
export function toIsbn10(isbn13: string): string | null {
  if (!isbn13.startsWith('978')) return null
  const core = isbn13.slice(3, 12)
  const sum = [...core].reduce((acc, d, i) => acc + Number(d) * (10 - i), 0)
  const check = (11 - (sum % 11)) % 11
  return core + (check === 10 ? 'X' : String(check))
}
