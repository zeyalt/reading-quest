import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase'
import { todayLocal } from '@/lib/utils'
import { syncPoints } from '@/lib/points'
import type { PointsTransaction } from '@/lib/types'

// Award any newly-earned points after a log change. A failure here must not
// fail the log save itself, so it's logged and swallowed.
async function awardPoints(
  supabase: ReturnType<typeof createServiceClient>,
  userId: string,
  changedDate: string,
): Promise<PointsTransaction[]> {
  try {
    return await syncPoints(supabase, userId, changedDate)
  } catch (e) {
    console.error('syncPoints failed:', e)
    return []
  }
}

export async function GET(req: NextRequest) {
  const supabase = createServiceClient()
  const { searchParams } = req.nextUrl
  const userId = searchParams.get('user_id')
  const bookId = searchParams.get('book_id')
  const from = searchParams.get('from')
  const to = searchParams.get('to')
  const limit = searchParams.get('limit')

  if (!userId) return NextResponse.json({ error: 'user_id required' }, { status: 400 })

  let query = supabase
    .from('reading_log')
    .select('*')
    .eq('user_id', userId)
    .order('date', { ascending: false })
    .order('logged_at', { ascending: false })

  if (bookId) query = query.eq('book_id', bookId)
  if (from) query = query.gte('date', from)
  if (to) query = query.lte('date', to)
  if (limit) query = query.limit(parseInt(limit))

  const { data, error } = await query
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const supabase = createServiceClient()
  const { user_id, book_id, current_page, date } = await req.json()

  if (!user_id) return NextResponse.json({ error: 'user_id required' }, { status: 400 })

  // Clients always send `date` (computed from the device clock); this is just a
  // safety fallback for direct API calls without one.
  const logDate = date ?? todayLocal()

  const { data, error } = await supabase
    .from('reading_log')
    .upsert(
      { user_id, book_id, current_page, date: logDate },
      { onConflict: 'user_id,book_id,date' },
    )
    .select()
    .single()

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const awarded = await awardPoints(supabase, user_id, logDate)
  return NextResponse.json({ ...data, awarded }, { status: 201 })
}

// Delete a single (user, book, date) log entry. Used when correcting
// retroactive entries from the schedule diary.
export async function DELETE(req: NextRequest) {
  const supabase = createServiceClient()
  const { user_id, book_id, date } = await req.json()
  if (!user_id || !book_id || !date) {
    return NextResponse.json(
      { error: 'user_id, book_id and date required' },
      { status: 400 },
    )
  }
  const { error } = await supabase
    .from('reading_log')
    .delete()
    .eq('user_id', user_id)
    .eq('book_id', book_id)
    .eq('date', date)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // Removing an entry raises the next day's page delta for that book, which can
  // turn it into a qualifying streak day — so sync here too.
  const awarded = await awardPoints(supabase, user_id, date)
  return NextResponse.json({ success: true, awarded })
}
