'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Star, ChevronRight } from 'lucide-react'
import type { PointsTransaction, Reward } from '@/lib/types'

// The reader's points at a glance: balance, where the points came from, and how
// far it is to the next reward.
export default function PointsCard({ balance, transactions, index }: { balance: number; transactions: PointsTransaction[]; index: number }) {
  const [rewards, setRewards] = useState<Reward[]>([])

  useEffect(() => {
    fetch('/api/rewards')
      .then((r) => (r.ok ? r.json() : []))
      .then(setRewards)
      .catch(() => {})
  }, [])

  const sum = (kind: PointsTransaction['kind']) => transactions.filter((t) => t.kind === kind).reduce((s, t) => s + t.amount, 0)
  const weekAgo = Date.now() - 7 * 86_400_000
  // Only what was earned by reading, so a parent's bonus doesn't inflate the week.
  const thisWeek = transactions
    .filter((t) => (t.kind === 'book' || t.kind === 'streak') && new Date(t.created_at).getTime() >= weekAgo)
    .reduce((s, t) => s + t.amount, 0)

  const sources = [
    { label: 'From books', value: sum('book') },
    { label: 'From streaks', value: sum('streak') },
    { label: 'Bonus', value: sum('adjust') },
    { label: 'Spent', value: -sum('redeem') },
  ]

  // Next goal is the cheapest reward still out of reach.
  const byCost = [...rewards].sort((a, b) => a.cost - b.cost)
  const next = byCost.find((r) => r.cost > balance)
  const affordable = byCost.filter((r) => r.cost <= balance).length

  return (
    <Link href="/rewards" className="sticker sticker-press pop block p-4 mb-5" style={{ ['--i' as string]: index, background: 'var(--color-card)' }}>
      <div className="flex items-center gap-2 mb-2">
        <span className="flex items-center justify-center rounded-xl flex-shrink-0" style={{ width: 30, height: 30, background: 'color-mix(in srgb, var(--candy-sun) 28%, transparent)', color: 'var(--candy-sun-ink)' }}>
          <Star size={17} />
        </span>
        <h2 className="text-base flex-1">My Points</h2>
        <ChevronRight size={15} color="var(--color-muted)" />
      </div>

      <div className="flex items-baseline gap-2 mb-3">
        <span className="text-3xl font-extrabold leading-none tabular-nums">{balance}</span>
        <span className="text-xs font-bold" style={{ color: 'var(--color-muted)' }}>
          +{thisWeek} from reading in the last 7 days
        </span>
      </div>

      <p className="text-[11px] font-bold mb-1" style={{ color: 'var(--color-muted)' }}>Where the points came from</p>
      <div className="grid grid-cols-4 gap-2 mb-3">
        {sources.map((s) => (
          <div key={s.label} className="rounded-xl py-1.5 text-center" style={{ background: 'var(--color-bg)' }}>
            <div className="text-sm font-extrabold tabular-nums">{s.value}</div>
            <div className="text-[11px]" style={{ color: 'var(--color-muted)' }}>{s.label}</div>
          </div>
        ))}
      </div>

      {next && (
        <>
          <p className="text-xs font-bold mb-1.5">
            {next.cost - balance} more for {next.emoji} {next.name}
          </p>
          <div className="h-2.5 rounded-full overflow-hidden" style={{ background: 'var(--color-surface)' }}>
            <div className="h-full rounded-full" style={{ width: `${Math.max(0, (balance / next.cost) * 100)}%`, background: 'var(--candy-orange)' }} />
          </div>
        </>
      )}
      {!next && affordable > 0 && <p className="text-xs font-bold">🎉 Enough for any reward in the shop!</p>}
    </Link>
  )
}
