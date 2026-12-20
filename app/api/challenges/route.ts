import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase'
import { verifyPin } from '@/lib/parent'

// GET /api/challenges → every (reader, book) a parent has tagged as a challenge.
// Open to everyone: readers see which of their books are challenges.
export async function GET() {
  const supabase = createServiceClient()
  const { data, error } = await supabase.from('book_challenges').select('user_id, book_id, from_page')
  // Before the 2026-12-20 migration has been run there is simply nothing tagged.
  if (error) return NextResponse.json([])
  return NextResponse.json(data)
}

type Change = { user_id: string; book_id: string; challenge: boolean }

// PUT { pin, changes: [{ user_id, book_id, challenge }] } → tag or untag. Parent only.
// (A single { pin, user_id, book_id, challenge } is accepted too.)
export async function PUT(req: NextRequest) {
  const supabase = createServiceClient()
  const body = await req.json()
  if (!(await verifyPin(supabase, body.pin))) return NextResponse.json({ error: 'Wrong PIN' }, { status: 401 })

  const changes: Change[] = Array.isArray(body.changes) ? body.changes : [body]
  if (changes.length === 0 || changes.some((c) => !c.user_id || !c.book_id)) {
    return NextResponse.json({ error: 'user_id and book_id required' }, { status: 400 })
  }

  const remove = changes.filter((c) => !c.challenge)
  // Tagging records the reader's page right now, so only pages read from here on
  // earn points. Already-tagged books keep their original starting page.
  const add = []
  for (const c of changes.filter((c) => c.challenge)) {
    const { data: last } = await supabase
      .from('reading_log').select('current_page').eq('user_id', c.user_id).eq('book_id', c.book_id)
      .order('date', { ascending: false }).limit(1)
    add.push({ user_id: c.user_id, book_id: c.book_id, from_page: last?.[0]?.current_page ?? 0 })
  }
  if (add.length) {
    const { error } = await supabase.from('book_challenges').upsert(add, { onConflict: 'user_id,book_id', ignoreDuplicates: true })
    if (error) return NextResponse.json({ error: error.message }, { status: 400 })
  }
  for (const c of remove) {
    const { error } = await supabase.from('book_challenges').delete().eq('user_id', c.user_id).eq('book_id', c.book_id)
    if (error) return NextResponse.json({ error: error.message }, { status: 400 })
  }
  return NextResponse.json({ changes: changes.map((c) => ({ ...c, challenge: !!c.challenge })) })
}
