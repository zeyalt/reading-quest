import { Flame } from 'lucide-react'

interface Props {
  streak: number
}

// Solid white pill with dark text: readable on any banner colour.
export default function StreakBadge({ streak }: Props) {
  return (
    <div
      className="flex items-center gap-1.5 px-3 py-1.5 rounded-full font-extrabold text-sm"
      style={{ background: '#FFFFFF', color: '#1A1A1A', border: '2px solid #1A1A1A' }}
    >
      <Flame size={16} color="#E8590C" fill={streak > 0 ? '#FFB13C' : 'none'} className={streak > 0 ? 'flame-pulse' : ''} />
      <span>{streak} day streak</span>
    </div>
  )
}
