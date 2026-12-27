import type { Position, StoredSection } from '../core/types'

/** A paragraph as the translator sees it: o and end are offsets in the original section. */
export interface Unit { o: number; end: number; text: string; head: boolean }
type Section = Pick<StoredSection, 'text' | 'blocks' | 'kinds' | 'skips'>

/** Whole paragraphs without footnote markers. Lines of one verse stay together, so a sentence is never cut. */
export function units({ text, blocks, kinds, skips }: Section): Unit[] {
  const out: Unit[] = []
  blocks.forEach((o, i) => {
    const to = blocks[i + 1] ?? text.length
    let t = '', at = o
    for (let k = 0; k < skips.length; k += 2) if (skips[k] < to && skips[k + 1] > at) { t += text.slice(at, Math.max(at, skips[k])); at = Math.min(to, skips[k + 1]) }
    t = (t + text.slice(at, to)).replace(/\s+/g, ' ').trim()
    if (!t) return
    const end = o + text.slice(o, to).trimEnd().length, last = out[out.length - 1]
    if (kinds[i] === 'b' && last) { last.text += '\n' + t; last.end = end } else out.push({ o, end, text: t, head: kinds[i] === 'h' })
  })
  return out
}
const wordy = (t: string) => /\p{L}/u.test(t)

export interface TranslatorOptions {
  load(s: number): Promise<StoredSection>
  translate(texts: string[]): Promise<string[]>
  kept(s: number): Promise<Map<number, string>>
  keep(s: number, list: [number, string][]): Promise<void>
  /** New paragraphs of section s are ready to be shown. */
  onReady(s: number): void
  onTrouble(message: string, fatal: boolean): void
}
interface Sec { units: Unit[]; done: Map<number, string> }
/** Google recommends about 5000 characters at a time. */
const BATCH = 4500, PARALLEL = 2

/** Fetches paragraphs in reading order, a little ahead of the reader, and remembers them. */
export class Translator {
  private o: TranslatorOptions
  private secs = new Map<number, Promise<Sec>>()
  private open = new Map<number, Sec>()
  private jobs = new Map<string, Promise<void>>()
  private queue: { s: number; list: Unit[]; run: () => void }[] = []
  private active = 0
  private tries = 0
  private timer = 0
  /** Set after an error that only the user can fix. */
  private stopped: Error | null = null
  private paused = false
  private dead = false
  constructor(o: TranslatorOptions) { this.o = o }

  section(s: number): Promise<Sec> {
    let p = this.secs.get(s)
    if (!p) {
      p = Promise.all([this.o.load(s), this.o.kept(s)]).then(([sec, done]) => {
        const x = { units: units(sec), done }
        for (const u of x.units) if (!wordy(u.text)) done.set(u.o, u.text)
        this.open.set(s, x)
        return x
      })
      p.catch(() => this.secs.delete(s))
      this.secs.set(s, p)
    }
    return p
  }
  /** What is known about a section right now, without waiting. */
  peek(s: number) { return this.open.get(s) }

  /** Resolves when all listed paragraphs are translated. */
  async fetch(s: number, list: Unit[]): Promise<void> {
    const { done } = await this.section(s)
    const jobs: Promise<void>[] = []
    let batch: Unit[] = [], n = 0
    const send = () => { if (batch.length) jobs.push(this.job(s, batch)); batch = []; n = 0 }
    for (const u of list) {
      if (done.has(u.o)) continue
      const old = this.jobs.get(s + ':' + u.o)
      if (old) { if (!jobs.includes(old)) jobs.push(old); continue }
      if (batch.length && (n + u.text.length > BATCH || batch.length >= 100)) send()
      batch.push(u); n += u.text.length
    }
    send()
    await Promise.all(jobs)
  }
  /** Same, for paragraphs that are only nice to have: errors are reported and tried again later. */
  want(s: number, list: Unit[]) {
    if (this.stopped || this.paused || this.dead || !list.length) return
    this.fetch(s, list).catch((e: Error & { kind?: string }) => {
      if (this.dead || this.paused || this.stopped === e) return
      if (e.kind !== 'later') return
      this.paused = true
      this.report(e)
      this.timer = window.setTimeout(() => { this.paused = false; this.o.onReady(s) }, Math.min(60, 3 * 2 ** this.tries++) * 1000)
    })
  }
  /** Tells about a lost connection once, until something works again. */
  report(e: Error & { kind?: string }) {
    if (e.kind !== 'later' || this.told) return
    this.told = true; this.o.onTrouble(e.message, false)
  }
  private told = false
  private job(s: number, list: Unit[]): Promise<void> {
    const p = new Promise<void>((ok, no) => {
      this.queue.push({ s, list, run: () => {
        this.active++
        this.work(s, list).then(ok, no).finally(() => { this.active--; for (const u of list) this.jobs.delete(s + ':' + u.o); this.next() })
      } })
    })
    p.catch(() => {})
    for (const u of list) this.jobs.set(s + ':' + u.o, p)
    this.next()
    return p
  }
  private next() { while (this.active < PARALLEL && this.queue.length) this.queue.shift()!.run() }
  private async work(s: number, list: Unit[]) {
    if (this.dead) throw new Error('closed')
    if (this.stopped) throw this.stopped
    const { done } = await this.section(s)
    try {
      const out = await this.o.translate(list.map((u) => u.text))
      const got = list.map((u, i): [number, string] => [u.o, out[i].trim() || u.text])
      for (const [o, t] of got) done.set(o, t)
      this.tries = 0; this.told = false
      // No room to keep them only means they are fetched again next time.
      void this.o.keep(s, got).catch(() => {})
      if (!this.dead) this.o.onReady(s)
    } catch (e) {
      const { kind, message } = e as Error & { kind?: string }
      if (kind === 'fatal' && !this.stopped) { this.stopped = e as Error; if (!this.dead) this.o.onTrouble(message, true) }
      // A paragraph Google cannot handle stays in the original.
      if (kind === 'bad') { for (const u of list) done.set(u.o, u.text); if (!this.dead) this.o.onReady(s); return }
      throw e
    }
  }
  /** The user may have fixed the reason. */
  resume() { this.stopped = null; this.paused = false; this.tries = 0; clearTimeout(this.timer) }
  destroy() { this.dead = true; clearTimeout(this.timer); this.queue = [] }
}

/** Where a stretch of translated text lies: paragraph start in the original, then offsets inside the translation. */
export interface Place { u: number; a: number; b: number }
export interface Chunk extends StoredSection { s: number; parts: { o: number; end: number; a: number; b: number }[]; translated: boolean }
const CHUNK = 2500

/**
 * The translated book for RSVP and the narrator, cut into portions of about 2500 characters so that nothing is
 * translated long before it is needed. Engines see each portion as a section; positions are converted back here.
 */
export class TranslatedBook {
  readonly count: number
  private first: number[] = []
  private tr: Translator
  private ready = new Map<number, Chunk>()
  /** Strict: fail instead of falling back to the original. */
  private strict: boolean
  constructor(sections: { chars: number }[], tr: Translator, strict: boolean) {
    this.tr = tr; this.strict = strict
    let n = 0
    for (const x of sections) { this.first.push(n); n += Math.max(1, Math.ceil(x.chars / CHUNK)) }
    this.count = n
  }
  private sectionOf(v: number) { let s = this.first.length - 1; while (s > 0 && this.first[s] > v) s--; return s }
  private static hold(us: Unit[], o: number) { let k = 0; while (k + 1 < us.length && us[k + 1].o <= o) k++; return us[k] as Unit | undefined }

  load = async (v: number): Promise<Chunk> => {
    const old = this.ready.get(v)
    if (old) return old
    const s = this.sectionOf(v), j = v - this.first[s], { units: all, done } = await this.tr.section(s)
    const us = all.filter((u) => Math.floor(u.o / CHUNK) === j)
    let translated = true
    try { await this.tr.fetch(s, us) } catch (e) { if (this.strict) throw e; translated = false; this.tr.report(e as Error) }
    const c: Chunk = { bookId: '', i: v, html: '', text: '', blocks: [], kinds: '', skips: [], s, parts: [], translated }
    for (const u of us) {
      const t = (translated ? done.get(u.o) : undefined) ?? u.text
      if (c.text) c.text += '\n'
      const a = c.text.length
      // Verse lines are pauses, just like line breaks in the original.
      let at = a
      t.split('\n').forEach((l, i) => { c.blocks.push(at); c.kinds += i ? 'b' : u.head ? 'h' : 'p'; at += l.length + 1 })
      c.text += t
      c.parts.push({ o: u.o, end: u.end, a, b: c.text.length })
    }
    this.ready.set(v, c)
    return c
  }
  async toBook(p: Position): Promise<Position> {
    await this.tr.section(p.s)
    await this.load(this.toBookNow(p)!.s)
    return this.toBookNow(p)!
  }
  /** null while the section is not loaded yet. The offset is only exact once the portion itself is loaded. */
  toBookNow(p: Position): Position | null {
    const sec = this.tr.peek(p.s)
    if (!sec) return null
    const u = TranslatedBook.hold(sec.units, p.o)
    if (!u) return { s: this.first[p.s], o: 0 }
    const v = this.first[p.s] + Math.floor(u.o / CHUNK), part = this.ready.get(v)?.parts.find((x) => x.o === u.o)
    if (!part) return { s: v, o: 0 }
    const f = Math.min(1, Math.max(0, (p.o - part.o) / Math.max(1, part.end - part.o)))
    return { s: v, o: part.a + Math.floor(f * (part.b - part.a)) }
  }
  /** Rounded up, so that converting back lands in the same word. */
  toOriginal(p: Position): Position {
    const c = this.ready.get(p.s)
    if (!c) return { s: this.sectionOf(p.s), o: 0 }
    const x = c.parts.find((q) => q.b >= p.o) ?? c.parts[c.parts.length - 1]
    if (!x) return { s: c.s, o: 0 }
    const f = Math.max(0, p.o - x.a) / Math.max(1, x.b - x.a)
    return { s: c.s, o: Math.min(x.end, x.o + Math.ceil(f * (x.end - x.o) - 1e-9)) }
  }
  place(p: { s: number; o: number; end: number }): Place | null {
    const c = this.ready.get(p.s), x = c?.translated ? c.parts.find((q) => q.b > p.o) : undefined
    return x ? { u: x.o, a: p.o - x.a, b: p.end - x.a } : null
  }
  /** A place inside a shown translation, as a position in this book. */
  from(s: number, u: number, k: number): Position | null {
    const v = this.first[s] + Math.floor(u / CHUNK), x = this.ready.get(v)?.parts.find((q) => q.o === u)
    return x ? { s: v, o: Math.min(x.b, x.a + k) } : null
  }
}
