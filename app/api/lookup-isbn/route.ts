import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase'
import { toIsbn10, toIsbn13 } from '@/lib/isbn'
import { Category, Language } from '@/lib/types'

export interface IsbnLookup {
  isbn: string
  found: boolean
  existing: { id: string; title: string } | null
  title: string
  author: string
  total_pages: number | null
  language: Language
  category: Category
  cover_url: string | null
  source: 'google' | 'openlibrary' | null
}

const LANG_CODES: Record<string, Language> = {
  en: 'English', eng: 'English',
  zh: 'Chinese', 'zh-cn': 'Chinese', 'zh-tw': 'Chinese', chi: 'Chinese', zho: 'Chinese',
  ms: 'Malay', may: 'Malay', msa: 'Malay',
  ta: 'Tamil', tam: 'Tamil',
}

function toLanguage(code: string | undefined, title: string): Language {
  if (code && LANG_CODES[code.toLowerCase()]) return LANG_CODES[code.toLowerCase()]
  // Catalogues often leave language blank; a Chinese title is a safe tell.
  if (/[一-鿿]/.test(title)) return 'Chinese'
  return code ? 'Other' : 'English'
}

// A best guess from catalogue subject tags, following the rule in lib/types.ts:
// fiction vs non-fiction first, then the first label that fits. The parent
// confirms it on the scan screen.
function toCategory(subjects: string[], pages: number | null): Category {
  const s = subjects.join(' ').toLowerCase()
  const fiction = /(?<!non-?)fiction|stories|fairy tales|picture book|novel/.test(s)
  const nonfiction = /non-?fiction/.test(s)

  if (nonfiction || (!fiction && /science|nature|animals|space|biography|history|sports|geography|manners|feelings/.test(s))) {
    if (/science|nature|animals|space|technology|weather|body|dinosaur|plants/.test(s)) return 'Science & Nature'
    if (/biography|history|sports|geography|countries|travel|singapore|people/.test(s)) return 'People & Places'
    return 'Life & Learning'
  }
  if (/comic|graphic novel|manga/.test(s)) return 'Comics'
  if (/readers|beginning reader|early reader|reading level/.test(s)) return 'Early Readers'
  if (/picture book|board book/.test(s)) return 'Picture Books'
  if (/myster|detective/.test(s)) return 'Mystery'
  // No useful tags: short books are almost always picture books.
  return pages != null && pages <= 48 ? 'Picture Books' : 'Chapter Books'
}

type Found = Omit<IsbnLookup, 'isbn' | 'found' | 'existing' | 'category'> & { subjects: string[] }

async function fromGoogle(isbn: string): Promise<Found | null> {
  // Without a key, Google shares one small anonymous daily quota across everyone.
  const key = process.env.GOOGLE_BOOKS_API_KEY ? `&key=${process.env.GOOGLE_BOOKS_API_KEY}` : ''
  const res = await fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}&maxResults=1${key}`)
  if (!res.ok) return null
  const v = (await res.json()).items?.[0]?.volumeInfo
  if (!v?.title) return null
  const title = v.subtitle ? `${v.title}: ${v.subtitle}` : v.title
  const language = toLanguage(v.language, title)
  return {
    title,
    author: (v.authors ?? []).join(', '),
    total_pages: v.pageCount || null,
    language,
    subjects: v.categories ?? [],
    cover_url: v.imageLinks?.thumbnail?.replace('http://', 'https://') ?? null,
    source: 'google',
  }
}

async function fromOpenLibrary(isbn: string): Promise<Found | null> {
  const res = await fetch(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`, {
    headers: { 'User-Agent': 'ReadingQuest/1.0 (family reading app)' },
  })
  if (!res.ok) return null
  const b = (await res.json())[`ISBN:${isbn}`]
  if (!b?.title) return null
  const title = b.subtitle ? `${b.title}: ${b.subtitle}` : b.title
  const language = toLanguage(undefined, title)
  return {
    title,
    author: (b.authors ?? []).map((a: { name: string }) => a.name).join(', '),
    total_pages: b.number_of_pages || null,
    language,
    subjects: (b.subjects ?? []).map((s: { name: string }) => s.name),
    cover_url: b.cover?.medium ? `${b.cover.medium}?default=false` : null,
    source: 'openlibrary',
  }
}

async function medianPages(isbn: string): Promise<number | null> {
  const res = await fetch(`https://openlibrary.org/search.json?isbn=${isbn}&fields=number_of_pages_median&limit=1`, {
    headers: { 'User-Agent': 'ReadingQuest/1.0 (family reading app)' },
  })
  if (!res.ok) return null
  return (await res.json()).docs?.[0]?.number_of_pages_median || null
}

// GET /api/lookup-isbn?isbn=... → book details from Google Books, falling back
// to Open Library, plus whether this ISBN is already in the family library.
export async function GET(req: NextRequest) {
  const isbn = toIsbn13(req.nextUrl.searchParams.get('isbn') ?? '')
  if (!isbn) return NextResponse.json({ error: 'That is not a valid ISBN.' }, { status: 400 })

  const supabase = createServiceClient()
  const { data: existing } = await supabase.from('books').select('id, title').eq('isbn', isbn).eq('is_active', true).maybeSingle()

  // ISBN prefixes for mainland China, Taiwan and Hong Kong publishers.
  // Catalogues often romanise these titles and drop the language.
  const chinesePublisher = /^(9787|978957|978986|978962|978988)/.test(isbn)

  const isbn10 = toIsbn10(isbn)
  const lookups = [() => fromGoogle(isbn), () => fromOpenLibrary(isbn)]
  if (isbn10) lookups.push(() => fromGoogle(isbn10))

  let found: Found | null = null
  for (const lookup of lookups) {
    found = await lookup().catch(() => null)
    if (found) break
  }

  // Google sometimes knows the title but not the page count; try Open Library for it.
  if (found?.source === 'google' && !found.total_pages) {
    const ol = await fromOpenLibrary(isbn).catch(() => null)
    if (ol?.total_pages) found.total_pages = ol.total_pages
    if (!found.cover_url && ol?.cover_url) found.cover_url = ol.cover_url
  }
  // Last resort for pages: the typical page count across the work's other editions.
  if (found && !found.total_pages) {
    found.total_pages = await medianPages(isbn).catch(() => null)
  }

  if (chinesePublisher && found) found.language = 'Chinese'

  // Books added before ISBNs were stored can only be matched by title.
  let match = existing ?? null
  if (!match && found) {
    const { data: all } = await supabase.from('books').select('id, title').eq('is_active', true)
    const key = found.title.toLowerCase().trim()
    match = (all ?? []).find((b) => b.title.toLowerCase().trim() === key) ?? null
  }

  const body: IsbnLookup = {
    isbn,
    found: !!found,
    existing: match,
    title: found?.title ?? '',
    author: found?.author ?? '',
    total_pages: found?.total_pages ?? null,
    language: found?.language ?? (chinesePublisher ? 'Chinese' : 'English'),
    category: found ? toCategory(found.subjects, found.total_pages) : 'Picture Books',
    cover_url: found?.cover_url ?? null,
    source: found?.source ?? null,
  }
  return NextResponse.json(body)
}
