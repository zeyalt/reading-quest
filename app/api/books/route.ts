import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase'
import { toIsbn13 } from '@/lib/isbn'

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
  const row: Record<string, unknown> = { title, author, total_pages, category, language: language ?? 'English', cover_color }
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
