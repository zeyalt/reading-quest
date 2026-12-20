import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase'
import { selectAll } from '@/lib/paged'
import type { PointsTransaction } from '@/lib/types'

// A reader's balance + transaction history (newest first).
// ?summary=1 sends only the totals the Home screen needs, not every row.
export async function GET(req: NextRequest) {
  const supabase = createServiceClient()
  const userId = req.nextUrl.searchParams.get('user_id')
  if (!userId) return NextResponse.json({ error: 'user_id required' }, { status: 400 })

  let data: PointsTransaction[]
  try {
    data = await selectAll<PointsTransaction>((from, to) =>
      supabase.from('points_transactions').select('*').eq('user_id', userId).order('created_at', { ascending: false }).order('id').range(from, to))
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
  const balance = data.reduce((s, r) => s + r.amount, 0)

  if (req.nextUrl.searchParams.get('summary')) {
    const byKind: Record<string, number> = {}
    for (const t of data) byKind[t.kind] = (byKind[t.kind] ?? 0) + t.amount
    const weekAgo = Date.now() - 7 * 86_400_000
    const earnedThisWeek = data
      .filter((t) => (t.kind === 'book' || t.kind === 'streak' || t.kind === 'pages') && new Date(t.created_at).getTime() >= weekAgo)
      .reduce((s, t) => s + t.amount, 0)
    return NextResponse.json({ balance, byKind, earnedThisWeek })
  }
  return NextResponse.json({ balance, transactions: data })
}
