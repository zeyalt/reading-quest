import {
  Image,
  Sprout,
  BookOpen,
  Search,
  MessageSquare,
  Leaf,
  Globe,
  HeartHandshake,
} from 'lucide-react'
import { Category, CATEGORY_COLORS, categoryOf } from '@/lib/types'

const ICONS: Record<Category, React.ComponentType<{ size?: number; strokeWidth?: number; color?: string }>> = {
  'Picture Books': Image,
  'Early Readers': Sprout,
  'Chapter Books': BookOpen,
  Mystery: Search,
  Comics: MessageSquare,
  'Science & Nature': Leaf,
  'People & Places': Globe,
  'Life & Learning': HeartHandshake,
}

interface Props {
  category: Category
  size?: number
  containerSize?: number
}

export default function CategoryIcon({ category, size = 18, containerSize = 40 }: Props) {
  const c = categoryOf(category)
  const Icon = ICONS[c]
  const color = CATEGORY_COLORS[c]

  return (
    <div
      className="rounded-xl flex items-center justify-center flex-shrink-0"
      style={{
        width: containerSize,
        height: containerSize,
        background: color + '18',
        border: `1.5px solid ${color}35`,
      }}
    >
      <Icon size={size} color={color} strokeWidth={2} />
    </div>
  )
}
