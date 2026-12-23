import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase'
import { toIsbn13 } from '@/lib/isbn'
import { CATEGORIES, LANGUAGES, Category, Language } from '@/lib/types'

export async function GET(req: NextRequest) {
  const supabase = createServiceClient()
  const active = req.nextUrl.searchParams.get('active')
  let query = supabase.from('books').select('*').order('category').order('title')
  if (active !== 'false') query = query.eq('is_active', true)
  const { data, error } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const supabase = createServiceClient()
  const { title, author, total_pages, category, language, cover_color, isbn } = await req.json()
  const pages = Number(total_pages)
  if (!String(title ?? '').trim()) return NextResponse.json({ error: 'Title required' }, { status: 400 })
  if (!Number.isInteger(pages) || pages < 1 || pages > 5000) return NextResponse.json({ error: 'Pages must be a whole number from 1 to 5000' }, { status: 400 })
  if (!CATEGORIES.includes(category as Category)) return NextResponse.json({ error: 'Unknown category' }, { status: 400 })
  if (language !== undefined && !LANGUAGES.includes(language as Language)) return NextResponse.json({ error: 'Unknown language' }, { status: 400 })
  const row: Record<string, unknown> = { title: String(title).trim(), author, total_pages: pages, category, language: language ?? 'English', cover_color }
  if (isbn) {
    const normalised = toIsbn13(String(isbn))
    if (!normalised) return NextResponse.json({ error: 'Invalid ISBN' }, { status: 400 })
    row.isbn = normalised
  }
  const { data, error } = await supabase.from('books').insert(row).select().single()
  if (error?.code === '23505') {
    return NextResponse.json({ error: 'This book is already in the library.' }, { status: 409 })
  }
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data, { status: 201 })
}
