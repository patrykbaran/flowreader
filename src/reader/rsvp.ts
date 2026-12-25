import type { Position, ReadingSettings, StoredSection } from '../core/types'
import { chunkLength, duration, tokenAt, tokenize, type Token } from './tokens'

export interface Clock { now(): number; frame(fn: (t: number) => void): number; cancel(id: number): void }
export const realClock: Clock = { now: () => performance.now(), frame: (f) => requestAnimationFrame(f), cancel: (i) => cancelAnimationFrame(i) }

export interface RsvpOptions {
  count: number
  load(s: number): Promise<StoredSection>
  settings(): ReadingSettings
  onShow(chunk: Token[]): void
  onMove(p: Position, words: number, ms: number): void
  onState(playing: boolean, ended: boolean): void
  clock?: Clock
}

/**
 * Word scheduler. Deadlines accumulate from the previous deadline rather than from "now", so frame
 * quantization never adds up and the real tempo equals the requested one.
 */
export class RsvpEngine {
  playing = false
  ended = false
  s = 0
  i = 0
  n = 1
  tokens: Token[] = []
  private text = ''
  private o: RsvpOptions
  private clock: Clock
  private raf = 0
  private deadline = 0
  private shown = 0
  private elapsed = 0
  private warm = 0
  private busy = false
  private next: { s: number; p: Promise<{ tokens: Token[]; text: string }> } | null = null
  private dead = false

  constructor(o: RsvpOptions) { this.o = o; this.clock = o.clock ?? realClock }

  private async fetch(s: number) {
    if (this.next?.s === s) return this.next.p
    const x = await this.o.load(s)
    return { tokens: tokenize(x), text: x.text }
  }
  private async enter(s: number) {
    const r = await this.fetch(s)
    this.next = null
    this.s = s; this.tokens = r.tokens; this.text = r.text
  }
  async open(p: Position) {
    await this.enter(p.s)
    if (this.dead) return
    this.i = Math.max(0, tokenAt(this.tokens, p.o))
    this.ended = false
    if (!this.tokens.length) { if (!(await this.jump(1))) await this.jump(-1) } else this.show()
  }
  get position(): Position { return { s: this.s, o: this.tokens[this.i]?.o ?? 0 } }
  get wpm() {
    const c = this.o.settings()
    if (!c.ramp) return c.rsvpWpm
    const k = Math.min(1, this.elapsed / (c.rampSec * 1000))
    return c.rsvpWpm * (c.rampFrom + (1 - c.rampFrom) * k)
  }
  private show() {
    this.n = chunkLength(this.tokens, this.i, this.o.settings().rsvpWords)
    this.o.onShow(this.tokens.slice(this.i, this.i + this.n))
  }
  refresh() { if (this.tokens.length) this.show() }
  private span() {
    const d = duration(this.tokens.slice(this.i, this.i + this.n), this.wpm, this.o.settings())
    // The first words after a start are slower so the eye can settle.
    return this.warm > 0 ? d * (1 + this.warm-- * 0.35) : d
  }
  play() {
    if (this.playing || !this.tokens.length) return
    if (this.ended) return
    this.playing = true; this.warm = 3
    this.shown = this.clock.now(); this.deadline = this.shown + this.span()
    this.raf = this.clock.frame(this.tick)
    this.o.onState(true, false)
  }
  pause() {
    if (!this.playing) return
    this.playing = false
    this.clock.cancel(this.raf)
    this.o.onState(false, this.ended)
  }
  destroy() { this.dead = true; this.pause() }

  private tick = (now: number) => {
    if (!this.playing) return
    this.raf = this.clock.frame(this.tick)
    if (this.busy || now < this.deadline - 4) return
    const ms = now - this.shown
    this.elapsed += Math.min(ms, 5000)
    const words = this.n
    if (this.i + this.n < this.tokens.length) {
      this.i += this.n; this.show()
      this.shown = now
      this.deadline += this.span()
      if (this.deadline < now) this.deadline = now + this.span()
      this.o.onMove(this.position, words, ms)
      if (!this.next && this.i > this.tokens.length * 0.7 && this.s + 1 < this.o.count) {
        const s = this.s + 1
        this.next = { s, p: this.o.load(s).then((x) => ({ tokens: tokenize(x), text: x.text })) }
      }
      return
    }
    this.busy = true
    void this.jump(1).then((ok) => {
      this.busy = false
      if (this.dead) return
      if (!ok) { this.ended = true; this.o.onMove({ s: this.s, o: this.tokens[this.tokens.length - 1].end }, words, ms); this.pause(); return }
      this.shown = this.clock.now(); this.deadline = this.shown + this.span()
      this.o.onMove(this.position, words, ms)
    })
  }
  /** Moves to the nearest section with words; places the cursor on its first or last word. */
  private async jump(dir: 1 | -1): Promise<boolean> {
    const from = this.s
    for (let s = from + dir; s >= 0 && s < this.o.count; s += dir) {
      await this.enter(s)
      if (this.tokens.length) { this.i = dir > 0 ? 0 : this.tokens.length - 1; this.show(); return true }
    }
    if (this.s !== from) await this.enter(from)
    return false
  }
  async step(dir: 1 | -1, unit: 'word' | 'sentence' | 'para') {
    const t = this.tokens
    if (!t.length || this.busy) return
    this.ended = false
    let i = this.i
    if (unit === 'word') i = dir > 0 ? i + this.n : i - Math.max(1, this.o.settings().rsvpWords)
    else {
      const at = (k: number) => (unit === 'sentence' ? t[k].sent : t[k].para)
      if (dir > 0) { i++; while (i < t.length && !at(i)) i++ } else {
        let a = i
        while (a > 0 && !at(a)) a--
        // Right at the beginning of the unit, go to the previous one; otherwise restart this one.
        if (i - a <= 2) { a--; while (a > 0 && !at(a)) a-- }
        i = i === 0 ? -1 : a
      }
    }
    if (i < 0 && this.i > 0) i = 0
    if (i < 0) { if (!(await this.jump(-1))) this.i = 0 } else if (i >= t.length) { if (!(await this.jump(1))) this.i = t.length - 1 } else this.i = i
    this.show()
    this.warm = 2
    if (this.playing) { this.shown = this.clock.now(); this.deadline = this.shown + this.span() }
    this.o.onMove(this.position, 0, 0)
  }
  /** The current paragraph, for the context preview. */
  context(): { before: string; now: string; after: string } {
    const t = this.tokens
    if (!t.length) return { before: '', now: '', after: '' }
    let a = this.i, b = this.i + this.n
    while (a > 0 && !t[a].para && this.i - a < 70) a--
    while (b < t.length && !t[b].para && b - this.i < 70) b++
    const o = t[this.i].o, e = t[this.i + this.n - 1].end
    return { before: this.text.slice(t[a].o, o), now: this.text.slice(o, e), after: this.text.slice(e, t[b - 1].end) }
  }
}
