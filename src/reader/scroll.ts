import type { Position } from '../core/types'
import type { Content } from './content'
import { SectionDom } from './dom'
import type { Layer } from './layer'
import type { Metrics } from './paged'
import type { Place, Translator } from './translation'

/** The line between translation and original, a third of the screen from the bottom. */
export const LINE = 0.67

/**
 * One continuous column of sections. Sections are appended below the viewport a few paragraphs per frame and
 * added or removed above it only at rest, so there is no visible seam between chapters.
 *
 * WebKit rounds scrollTop to whole pixels, which makes slow scrolling step visibly (and at < 0.5 px per frame
 * stop altogether). Autoscroll therefore moves the column with a sub-pixel transform (`shift`) and folds the
 * whole pixels back into scrollTop on pause.
 */
export class ScrollView {
  readonly el: HTMLElement
  private body: HTMLElement
  private head: HTMLElement
  private tail: HTMLElement
  private items: SectionDom[] = []
  private pos: Position = { s: 0, o: 0 }
  private m!: Metrics
  private shift = 0
  private timer = 0
  private touching = false
  private moving = false
  private expected = -1
  /** Set by gestures and page commands; scrolling without it never changes the shared position. */
  private intent = false
  private busy = false
  private again = false
  private dead = false
  /** Autoscroll is running: content above must not change and scroll events are ours. */
  driven = false
  /** Reading line, in px from the top of the screen. */
  anchor = 0
  private layer: Layer | null = null
  private tr: Translator | null = null
  private rule: HTMLElement | null = null
  private lastY = 0
  private content: Content
  private count: number
  private own: () => boolean
  private onMove: (p: Position, settled: boolean) => void
  private cleanup: (() => void)[] = []
  private lastReport = 0

  constructor(host: HTMLElement, content: Content, own: () => boolean, onMove: (p: Position, settled: boolean) => void) {
    this.content = content; this.count = content.book.sections.length; this.own = own; this.onMove = onMove
    const div = (c: string) => { const d = document.createElement('div'); d.className = c; return d }
    this.el = div('scroll'); this.body = div('scroll-body'); this.head = div('scroll-pad'); this.tail = div('scroll-pad')
    this.body.append(this.head, this.tail); this.el.append(this.body); host.append(this.el)
    const on = (e: string, f: () => void) => { this.el.addEventListener(e, f, { passive: true }); this.cleanup.push(() => this.el.removeEventListener(e, f)) }
    on('scroll', () => {
      this.wipe(this.lead())
      if (this.driven || Math.abs(this.el.scrollTop - this.expected) < 2) return
      this.expected = -1
      if (!this.intent) return
      this.moving = true
      const now = performance.now()
      if (now - this.lastReport > 250) {
        this.lastReport = now; this.report(false)
        // Text that only flies by is not worth translating.
        const y = this.el.scrollTop, slow = Math.abs(y - this.lastY) < this.m.height * 0.4
        this.lastY = y
        if (slow) this.want()
      }
      clearTimeout(this.timer); this.timer = window.setTimeout(this.settle, 150)
    })
    on('touchstart', () => { this.touching = true; this.intent = true })
    on('wheel', () => { this.intent = true })
    const up = () => { this.touching = false; if (this.moving) { clearTimeout(this.timer); this.timer = window.setTimeout(this.settle, 150) } }
    on('touchend', up); on('touchcancel', up)
  }
  get position() { return this.pos }
  get atRest() { return !this.touching && !this.moving }
  get height() { return this.m.height }

  private settle = () => {
    if (this.dead || this.touching) return
    this.moving = false
    this.report(true)
    void this.fill()
    this.dress(false); this.wipe(); this.want()
  }
  private report(settled: boolean) {
    const p = this.at(this.anchor)
    if (p) { this.pos = p; this.onMove(p, settled) }
    void this.fill()
  }
  private apply(d: SectionDom) {
    d.el.className = this.own() ? 'bk own' : 'bk'
  }
  private setMetrics(m: Metrics, anchor: number) {
    this.m = m; this.anchor = anchor
    const margin = Math.round(Math.max(m.margin, (m.width - 680) / 2))
    this.body.style.paddingInline = margin + 'px'
    this.body.style.setProperty('--page-h', m.height - m.top - m.bottom + 'px')
    this.pads()
  }
  private pads() {
    // Room to bring the first and the last line to the reading line.
    const first = this.items[0]?.i ?? 0, last = this.items[this.items.length - 1]?.i ?? 0
    this.head.style.height = (first === 0 ? Math.max(this.m.top + 12, this.anchor) : 0) + 'px'
    this.tail.style.height = (last === this.count - 1 ? this.m.height - this.anchor : this.m.height) + 'px'
  }

  async open(p: Position, m: Metrics, anchor: number) {
    const sec = await this.content.section(p.s)
    await this.layer?.prepare(p.s)
    if (this.dead) return
    const d = new SectionDom(sec, this.content, this.own())
    this.items.forEach((x) => x.destroy())
    this.items = [d]
    this.pos = p
    this.unshift()
    d.mount(); this.head.after(d.el)
    this.setMetrics(m, anchor)
    this.layer?.dress(this.items, () => true, false)
    this.place(); this.wipe()
    this.want()
    await this.fill()
  }
  private unshift() { this.shift = 0; this.body.style.transform = '' }
  /** Scrolls by most of a screen, for keyboards. */
  page(dir: 1 | -1, animate: boolean) { this.intent = true; this.el.scrollBy({ top: dir * this.m.height * 0.82, behavior: animate ? 'smooth' : 'instant' }) }
  private scrollTo(y: number) { const t = Math.max(0, Math.round(y)); this.el.scrollTop = t; this.expected = this.el.scrollTop }
  /** Puts the shared position on the reading line. */
  private place() {
    const d = this.items.find((x) => x.i === this.pos.s)
    if (!d) return
    this.intent = false
    const y = this.pos.o <= 0 ? d.el.getBoundingClientRect().top : d.rectOf(this.pos.o).top
    this.scrollTo(this.el.scrollTop + y - this.anchor)
  }
  relayout(m: Metrics, anchor: number) {
    if (!this.items.length) return
    this.unshift()
    this.items.forEach((d) => { d.mount(); this.apply(d) })
    this.setMetrics(m, anchor)
    this.layer?.refit()
    this.place(); this.wipe()
    void this.fill(); this.want()
  }
  async go(p: Position) {
    this.pos = p
    clearTimeout(this.timer); this.moving = false
    if (!this.items.some((x) => x.i === p.s)) return this.open(p, this.m, this.anchor)
    this.unshift()
    this.items.find((x) => x.i === p.s)!.mount()
    this.layer?.dress(this.items, () => true, false)
    this.place(); this.wipe()
    this.want()
    await this.fill()
  }

  // --- translation ---
  /** Turns the translated layer on or off without moving the text being read. */
  async translate(tr: Translator | null, layer: Layer | null) {
    const { pos } = this
    this.layer?.destroy(); this.rule?.remove(); this.rule = null
    this.tr = tr; this.layer = layer
    if (layer) { this.rule = document.createElement('i'); this.rule.className = 'rule'; this.rule.style.top = LINE * 100 + '%'; this.el.after(this.rule) }
    if (!this.items.length) return
    if (layer) { await Promise.all(this.items.map((d) => layer.prepare(d.i))); if (this.dead || this.layer !== layer) return; layer.dress(this.items, () => true, false) }
    this.pos = pos
    this.place(); this.wipe(); this.want()
  }
  private wipe(lead = 0) {
    if (!this.layer || !this.rule) return
    // Measured, not computed: Safari may shift the whole page under its toolbars.
    const r = this.rule.getBoundingClientRect()
    this.layer.wipe((r.top + r.bottom) / 2 + lead)
  }
  private last = { y: 0, t: 0, v: 0 }
  /** iOS moves the text on its own and shows our answer about 40 ms later, so under a finger the edge has to aim ahead. */
  private lead() {
    const y = this.el.scrollTop, t = performance.now(), dt = t - this.last.t, v = dt > 80 ? 0 : dt > 4 ? (this.last.v + (y - this.last.y) / dt) / 2 : this.last.v
    this.last = { y, t, v }
    return this.driven || this.atRest ? 0 : Math.max(-60, Math.min(60, v * 25))
  }
  /** Asks for the paragraphs on the screen and a little further, so they are ready before the line gets there. */
  private want() {
    if (!this.layer || !this.tr || !this.m) return
    const H = this.m.height
    for (const d of this.items) if (!this.tr.peek(d.i)) void this.layer.prepare(d.i).then(() => { if (!this.dead) { this.dress(false); this.want() } })
    for (const [s, list] of this.layer.missing(this.items, -0.4 * H, 2.2 * H)) this.tr.want(s, list)
  }
  /** Shows translations that have arrived and keeps the line being read where it is. */
  private dress(fresh: boolean) {
    const l = this.layer, d = this.items.find((x) => x.i === this.pos.s)
    if (!l || !d) return
    const calm = this.driven || this.atRest, y = () => (this.pos.o <= 0 ? d.el.getBoundingClientRect() : d.rectOf(this.pos.o)).top, y0 = y()
    // While a finger moves the text, only what lies below the top edge may change: correcting the offset would stop the finger.
    if (!l.dress(this.items, calm ? () => true : (top) => top > 0, fresh)) return
    if (calm) { const dy = y() - y0; if (Math.abs(dy) > 0.01) this.nudge(dy) }
    this.wipe()
    this.onDress()
  }
  onDress: () => void = () => {}
  /** New translations are ready. */
  refresh() { this.dress(true); this.want() }

  /** Where a sentence is drawn: in the translation if it comes from there. */
  private where(p: Position, end: number, t?: Place | null) {
    const d = this.items.find((x) => x.i === p.s)
    if (!d?.complete) return null
    return (t && this.layer?.rect(d, t)) || { top: d.rectOf(p.o).top, bottom: d.rectOf(Math.max(p.o, end - 1)).bottom }
  }
  /** Is any part of the text between p and end on the screen? */
  shows(p: Position, end: number, t?: Place | null) { const r = this.where(p, end, t); return !!r && r.bottom > 0 && r.top < this.m.height }
  /** Keeps the sentence being heard in the upper part of the screen. Moves only when it has to, so the text mostly rests. */
  follow(p: Position, end: number, animate: boolean, t?: Place | null) {
    const r = this.where(p, end, t)
    this.pos = p
    if (!r) { void this.go(p); return }
    const { top, bottom } = r, H = this.m.height
    if (top >= this.m.top && bottom <= H * 0.62) return
    if (!animate || Math.abs(top - this.anchor) > 1.5 * H) { void this.go(p); return }
    this.intent = false; this.expected = -1
    this.el.scrollTo({ top: Math.max(0, this.el.scrollTop + top - this.anchor), behavior: 'smooth' })
    clearTimeout(this.timer); this.timer = window.setTimeout(() => { void this.fill(); this.want() }, 700)
  }

  /** Position of the first line whose bottom is below y (screen px). */
  at(y: number): Position | null {
    for (const d of this.items) {
      if (!d.complete) return d === this.items[0] ? null : { s: d.i, o: 0 }
      const r = d.el.getBoundingClientRect()
      if (r.bottom <= y && d !== this.items[this.items.length - 1]) continue
      if (r.top >= y) return { s: d.i, o: 0 }
      return { s: d.i, o: Math.min(d.length, d.find((q) => q.bottom > y + 3)) }
    }
    return null
  }
  private below() { const l = this.items[this.items.length - 1]; return l.el.getBoundingClientRect().bottom - this.m.height }
  private above() { return -this.items[0].el.getBoundingClientRect().top }

  private async fill() {
    if (this.busy) { this.again = true; return }
    this.busy = true
    try {
      do {
        this.again = false
        while (!this.dead && this.items.length) {
          const last = this.items[this.items.length - 1], first = this.items[0], H = this.m.height
          if (!last.complete) { if (last.mountSome(3000)) this.pads(); this.dress(false); await frame(); continue }
          if (this.below() < 2.5 * H && last.i + 1 < this.count) {
            const sec = await this.content.section(last.i + 1)
            await this.layer?.prepare(last.i + 1)
            if (this.dead || this.items[this.items.length - 1] !== last) continue
            const d = new SectionDom(sec, this.content, this.own())
            this.items.push(d); this.tail.before(d.el)
            continue
          }
          if (!this.driven && this.above() < 1.5 * H && first.i > 0) {
            const sec = await this.content.section(first.i - 1)
            await this.layer?.prepare(first.i - 1)
            while (!this.dead && !this.driven && !this.atRest) await frame()
            if (this.dead || this.driven || this.items[0] !== first) break
            const d = new SectionDom(sec, this.content, this.own())
            const y0 = first.el.getBoundingClientRect().top
            d.mount(); this.items.unshift(d); this.head.after(d.el); this.pads()
            this.layer?.dress(this.items, () => true, false)
            this.scrollTo(this.el.scrollTop + first.el.getBoundingClientRect().top - y0); this.wipe()
            await frame()
            continue
          }
          break
        }
        this.trim()
        // A chapter added here has not been asked for yet, and after a cover nothing else would do it.
        if (!this.dead) this.want()
      } while (this.again && !this.dead)
    } finally { this.busy = false }
  }
  /** Frees sections far from the screen. Above the viewport the offset is corrected in the same frame. */
  private trim() {
    const H = this.m?.height
    if (this.dead || !H || (!this.driven && !this.atRest)) return
    while (this.items.length > 3 && this.items[1].el.getBoundingClientRect().top < -5 * H) {
      const y0 = this.items[1].el.getBoundingClientRect().top
      this.items.shift()!.destroy(); this.pads()
      this.nudge(this.items[0].el.getBoundingClientRect().top - y0)
    }
    while (this.items.length > 3 && this.items[this.items.length - 1].el.getBoundingClientRect().top > 8 * H) { this.items.pop()!.destroy(); this.pads() }
    this.layer?.keep(this.items)
  }
  private nudge(dy: number) {
    const y = this.el.scrollTop + this.shift + dy
    const base = Math.max(0, Math.floor(y))
    this.scrollTo(base)
    if (this.driven) this.move(y - this.el.scrollTop); else this.unshift()
  }

  // --- autoscroll ---
  private move(s: number) { this.shift = s; this.body.style.transform = `translate3d(0,${-s}px,0)` }
  /** Moves content up by dy px (fractions allowed). Returns false at the end of the book. */
  advance(dy: number): boolean {
    this.move(this.shift + dy); this.wipe()
    return true
  }
  get finished() {
    const l = this.items[this.items.length - 1]
    return !!l && l.i === this.count - 1 && l.complete && l.el.getBoundingClientRect().bottom <= this.anchor + 4
  }
  /** Folds the transform into scrollTop so that native touch scrolling can take over. */
  commit() {
    const y = this.el.scrollTop + this.shift
    this.unshift(); this.scrollTo(y); this.wipe()
  }
  /** Called a few times per second while running. */
  tick(): Position | null {
    const p = this.at(this.anchor)
    if (p) this.pos = p
    void this.fill(); this.want()
    return p
  }
  /** Characters per pixel just below the reading line. */
  density(): number | null {
    const a = this.at(this.anchor - 30), b = this.at(this.anchor + this.m.height * 0.3)
    if (!a || !b) return null
    let n = b.o - a.o
    for (let s = a.s; s < b.s; s++) n += this.content.book.sections[s].chars
    return n / (this.m.height * 0.3 + 30)
  }
  get visible(): [Position, Position] {
    return [this.at(this.m.top) ?? this.pos, this.at(this.m.height - this.m.bottom) ?? this.pos]
  }
  get sections() { return this.items }
  destroy() { this.dead = true; clearTimeout(this.timer); this.cleanup.forEach((f) => f()); this.items.forEach((d) => d.destroy()); this.rule?.remove(); this.el.remove() }
}
const frame = () => new Promise<void>((r) => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); r() }) })
