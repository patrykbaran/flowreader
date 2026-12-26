import { changed, db, uid } from '../core/db'
import { wordsAt } from '../core/position'
import type { Book, Mode, Position, Session } from '../core/types'

const KEY = 'session'
/** A page left open longer than this counts as walking away. */
export const PAGE_CAP = 150_000
const MIN_ACTIVE = 5_000

/**
 * Measures one continuous stretch of reading in one mode. Autoscroll, RSVP and the narrator report time only while they
 * run; in classic mode time counts between page turns, up to PAGE_CAP per page.
 */
export class SessionTracker {
  private s: Session
  private book: Book
  private last = 0
  private pos: Position | null = null
  private saved = 0
  constructor(book: Book, mode: Mode, wpm: number, now = Date.now()) {
    this.book = book
    this.s = { id: uid(), bookId: book.id, title: book.title, mode, start: now, end: now, active: 0, words: 0, tempo: mode === 'classic' || mode === 'voice' ? [] : [[0, Math.round(wpm)]] }
    this.last = now
  }
  get mode() { return this.s.mode }
  get value() { return this.s }
  /** Classic: the reader moved from one place to another. */
  page(p: Position, now = Date.now()) {
    const dt = now - this.last
    const words = this.pos ? wordsAt(this.book, p) - wordsAt(this.book, this.pos) : 0
    const from = this.pos
    this.pos = p; this.last = now
    if (!from || dt < 700) return
    const wpm = words / (dt / 60_000)
    // Backward moves cost time but add no words; leafing through faster than anyone reads adds neither.
    if (words > 0 && wpm > 1500) return
    this.add(Math.min(dt, PAGE_CAP), words > 0 && words < 2500 ? words : 0, now)
  }
  start(p: Position, now = Date.now()) { this.pos = p; this.last = now }
  /** Autoscroll, RSVP and the narrator. */
  run(ms: number, words: number, now = Date.now()) { this.add(ms, words, now) }
  tempo(wpm: number) {
    const t = this.s.tempo, w = Math.round(wpm), at = Math.round(this.s.active / 1000)
    const l = t[t.length - 1]
    if (l && l[1] === w) return
    if (l && at - l[0] < 3) l[1] = w; else if (t.length < 200) t.push([at, w])
  }
  /** The app went to the background: credit the current page, then stop the clock. */
  suspend(now = Date.now()) {
    if (this.s.mode === 'classic' && this.pos) { const dt = now - this.last; if (dt > 700) this.add(Math.min(dt, PAGE_CAP), 0, now) }
    this.last = now
    this.journal()
  }
  resume(now = Date.now()) { this.last = now }
  private add(ms: number, words: number, now: number) {
    this.s.active += ms; this.s.words += words; this.s.end = now
    if (now - this.saved > 15_000) { this.saved = now; void this.save() }
  }
  private get worth() { return this.s.active >= MIN_ACTIVE }
  private journal() { if (this.worth) try { localStorage.setItem(KEY, JSON.stringify(this.s)) } catch { /* best effort */ } }
  async save() {
    if (!this.worth) return
    this.journal()
    await (await db()).put('sessions', { ...this.s, words: Math.round(this.s.words), tempo: [...this.s.tempo] })
    changed('sessions')
  }
}
export async function recoverSession() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Session | null
    if (!s?.id) return
    const d = await db(), old = await d.get('sessions', s.id)
    if (!old || old.active < s.active) await d.put('sessions', { ...s, words: Math.round(s.words) })
    localStorage.removeItem(KEY)
  } catch { /* nothing to recover */ }
}

/** Words per minute actually achieved per mode, weighted by time, from recent sessions. */
export function paces(ss: Session[]): Record<Mode, number | null> {
  const out = { classic: null, auto: null, rsvp: null, voice: null } as Record<Mode, number | null>
  for (const m of Object.keys(out) as Mode[]) {
    let w = 0, t = 0
    for (const s of ss.filter((x) => x.mode === m && x.words > 0).sort((a, b) => b.start - a.start).slice(0, 30)) { w += s.words; t += s.active }
    if (t > 120_000 && w > 100) out[m] = w / (t / 60_000)
  }
  return out
}
