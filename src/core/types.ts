export type Mode = 'classic' | 'auto' | 'rsvp' | 'voice'
export type Flow = 'paged' | 'scroll'
export type Theme = 'auto' | 'light' | 'dark' | 'black' | 'sepia' | 'custom'
export type Status = 'unread' | 'reading' | 'finished'

/**
 * The one shared reading position: section index + character offset in that section's normalized text.
 * The stored section HTML never changes after import, so the pair is independent of any styling or layout.
 */
export interface Position { s: number; o: number }

export interface SavedPosition extends Position {
  bookId: string
  /** Text that starts at the offset. Lets the position heal if a future parser version shifts offsets. */
  ctx: string
  frac: number
  mode: Mode
  at: number
}

export interface SectionMeta { chars: number; words: number; start: number; startWords: number }
export interface TocItem extends Position { title: string; depth: number }
export interface BookFont { family: string; weight: string; style: string; path: string }

export interface Book {
  id: string
  hash: string
  title: string
  author: string
  series?: string
  language: string
  publisher?: string
  year?: string
  description?: string
  format: 'epub' | 'txt'
  size: number
  addedAt: number
  openedAt?: number
  finishedAt?: number
  status: Status
  favorite: boolean
  collections: string[]
  /** Profile pinned to this book by the user. */
  profileId?: string
  sections: SectionMeta[]
  toc: TocItem[]
  chars: number
  words: number
  hasCover: boolean
  css: string
  fonts: BookFont[]
  engine: number
}

/** kinds: one char per block: p paragraph, h heading, b line break, i list item */
export interface StoredSection { bookId: string; i: number; html: string; text: string; blocks: number[]; kinds: string; skips: number[] }
export interface Resource { bookId: string; path: string; type: string; data: ArrayBuffer }
export interface Cover { bookId: string; type: string; data: ArrayBuffer }
export interface SourceFile { bookId: string; name: string; data: ArrayBuffer }
export interface Collection { id: string; name: string; order: number }

export interface Annotation {
  id: string
  bookId: string
  type: 'bookmark' | 'highlight'
  s: number
  o: number
  end: number
  text: string
  note: string
  createdAt: number
}

export interface ReadingSettings {
  mode: Mode
  flow: Flow
  font: string
  size: number
  weight: number
  line: number
  letter: number
  word: number
  para: number
  /** First-line indent of paragraphs. */
  indent: boolean
  margin: number
  align: 'left' | 'justify'
  hyphens: boolean
  theme: Theme
  text: string
  bg: string
  accent: string
  dim: number
  header: boolean
  footer: 'none' | 'progress' | 'chapter'
  autoWpm: number
  autoAdaptive: boolean
  focus: boolean
  focusPos: number
  focusLines: number
  focusDim: number
  rsvpWpm: number
  rsvpWords: number
  rsvpSize: number
  orp: string
  rsvpAdaptive: boolean
  pauseComma: number
  pauseSentence: number
  pausePara: number
  context: boolean
  guides: boolean
  ramp: boolean
  rampFrom: number
  rampSec: number
  voice: string
  voiceRate: number
  /** Accent for English books. */
  english: 'en-US' | 'en-GB'
  /** Keeps the screen on while listening. */
  voiceWake: boolean
  tapTurn: boolean
  swipeSpeed: boolean
  wake: 'playing' | 'always' | 'never'
}

export interface Profile { id: string; name: string; order: number; settings: ReadingSettings }

/** What the reader looked like when this book was last open: profile + unsaved temporary changes. */
export interface BookState { bookId: string; profileId: string; draft: Partial<ReadingSettings>; mode: Mode; translate?: boolean }

export interface Session {
  id: string
  bookId: string
  title: string
  mode: Mode
  start: number
  end: number
  /** Time spent actually reading, without idle or background time. */
  active: number
  words: number
  tempo: [number, number][]
}

export interface AppSettings {
  appearance: 'auto' | 'light' | 'dark' | 'black' | 'sepia'
  defaultProfile: string
  view: 'grid' | 'list'
  sort: 'recent' | 'title' | 'author' | 'added' | 'progress'
  dailyMinutes: number
  weeklyMinutes: number
  lastBackup: number
}
