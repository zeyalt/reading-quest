export interface User {
  id: string
  name: string
  avatar_emoji: string
  avatar_color: string
  main_language: Language | null
  second_language: Language | null
  created_at: string
}

export interface Book {
  id: string
  title: string
  author: string | null
  total_pages: number
  category: Category
  language: Language
  cover_color: string
  created_at: string
  is_active: boolean
  isbn?: string | null
}

export interface ReadingLog {
  id: string
  user_id: string
  book_id: string
  date: string // YYYY-MM-DD
  current_page: number
  logged_at: string
}

// Parent-controlled config. `pin_hash` never leaves the server; clients get
// `has_pin` instead.
export interface FamilySettings {
  has_pin: boolean
  streak_cap: number | null
  book_points_main: number
  book_points_second: number
  family_goal_pages: number
  family_goal_reward: string | null
  points_start_date: string // YYYY-MM-DD
  // Challenge books pay page_points_challenge points for every page_points_every
  // pages read after tagging; pages count from page_points_start.
  page_points_challenge: number
  page_points_every: number
  page_points_start: string // YYYY-MM-DD
}

// A book a parent has tagged as a challenge for one reader.
export interface BookChallenge {
  user_id: string
  book_id: string
  from_page?: number // the reader's page when it was tagged
}

export interface Reward {
  id: string
  name: string
  emoji: string
  cost: number
  is_active: boolean
  created_at: string
}

export type PointsKind = 'streak' | 'book' | 'redeem' | 'adjust' | 'pages'

export interface PointsTransaction {
  id: string
  user_id: string
  amount: number
  kind: PointsKind
  description: string
  ref_key: string | null
  created_at: string
}

// One label per book. Decide fiction vs non-fiction first, then take the
// first label that fits:
//   Fiction, by form:        Comics → Early Readers → Picture Books → Mystery → Chapter Books
//   Non-fiction, by subject: Science & Nature → People & Places → Life & Learning
// Language is a separate field, so it is never a category.
export type Category =
  | 'Picture Books'
  | 'Early Readers'
  | 'Chapter Books'
  | 'Mystery'
  | 'Comics'
  | 'Science & Nature'
  | 'People & Places'
  | 'Life & Learning'

export type Language =
  | 'English'
  | 'Chinese'
  | 'Malay'
  | 'Tamil'
  | 'Other'

export const CATEGORIES: Category[] = [
  'Picture Books',
  'Early Readers',
  'Chapter Books',
  'Mystery',
  'Comics',
  'Science & Nature',
  'People & Places',
  'Life & Learning',
]

export const LANGUAGES: Language[] = [
  'English',
  'Chinese',
  'Malay',
  'Tamil',
  'Other',
]

export const CATEGORY_COLORS: Record<Category, string> = {
  'Picture Books': '#EE4266',
  'Early Readers': '#00A88C',
  'Chapter Books': '#4A90D9',
  Mystery: '#5C6BC0',
  Comics: '#FF6B35',
  'Science & Nature': '#2E9E5B',
  'People & Places': '#D97706',
  'Life & Learning': '#845EC2',
}

// Fallback for rows that still carry a retired label (e.g. an old cached book).
export function categoryOf(c: string): Category {
  return (CATEGORIES as string[]).includes(c) ? (c as Category) : 'Chapter Books'
}

export const LANGUAGE_FLAGS: Record<Language, string> = {
  English: '🇬🇧',
  Chinese: '🇨🇳',
  Malay: '🇲🇾',
  Tamil: '🇮🇳',
  Other: '🌐',
}

export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export const AVATAR_OPTIONS = ['🦊', '🐰', '🐻', '🦝', '🐸', '🦋', '🦉', '🐢', '🦦', '🦁', '🐼', '🦜', '🦆', '🐱', '🐶', '🦇', '🐙', '🦈']

export const AVATAR_COLORS = [
  '#FF6B35', '#FFD93D', '#00C9A7', '#4A90D9',
  '#EE4266', '#845EC2', '#2EC4B6', '#E85D75',
]
