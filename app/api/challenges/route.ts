import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase'
import { verifyPin } from '@/lib/parent'

// GET /api/challenges → every (reader, book) a parent has tagged as a challenge.
// Open to everyone: readers see which of their books are challenges.
export async function GET() {
  const supabase = createServiceClient()
  const { data, error } = await supabase.from('book_challenges').select('user_id, book_id')
  // Before the 2026-12-20 migration has been run there is simply nothing tagged.
  if (error) return NextResponse.json([])
  return NextResponse.json(data)
}

// PUT { pin, user_id, book_id, challenge } → tag or untag. Parent only.
export async function PUT(req: NextRequest) {
  const supabase = createServiceClient()
  const { pin, user_id, book_id, challenge } = await req.json()
  if (!(await verifyPin(supabase, pin))) return NextResponse.json({ error: 'Wrong PIN' }, { status: 401 })
  if (!user_id || !book_id) return NextResponse.json({ error: 'user_id and book_id required' }, { status: 400 })

  const { error } = challenge
    ? await supabase.from('book_challenges').upsert({ user_id, book_id }, { onConflict: 'user_id,book_id' })
    : await supabase.from('book_challenges').delete().eq('user_id', user_id).eq('book_id', book_id)
  if (error) return NextResponse.json({ error: error.message }, { status: 400 })
  return NextResponse.json({ user_id, book_id, challenge: !!challenge })
}
