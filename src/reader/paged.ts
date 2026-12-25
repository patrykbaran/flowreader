import type { Position } from '../core/types'
import type { Content } from './content'
import { SectionDom } from './dom'

export interface Metrics { width: number; height: number; top: number; bottom: number; margin: number }
interface Entry { dom: SectionDom; wrap: HTMLElement; pages: number }

/**
 * Paged reading. Each section is laid out in CSS columns inside a native horizontal scroller with scroll
 * snapping, so swipes run on the compositor with system physics. Neighbor sections are laid out in advance
 * so a swipe across a chapter boundary looks like any other page turn.
 */
export class PagedView {
  readonly el: HTMLElement
  private row: HTMLElement
  private items: Entry[] = []
  private pos: Position = { s: 0, o: 0 }
  private m!: Metrics
  private timer = 0
  private touching = false
  /** True after a gesture or a page-turn command. Any other scrolling is WebKit re-snapping after a layout change. */
  private intent = false
  private target: number | null = null
  private busy = false
  private dead = false
  private content: Content
  private count: number
  private own: () => boolean
  private onMove: (p: Position, by: number) => void
  private lastPage = 0
  private cleanup: (() => void)[] = []

  constructor(host: HTMLElement, content: Content, own: () => boolean, onMove: (p: Position, by: number) => void) {
    this.content = content; this.count = content.book.sections.length; this.own = own; this.onMove = onMove
    this.el = document.createElement('div'); this.el.className = 'paged'
    this.row = document.createElement('div'); this.row.className = 'paged-row'
    this.el.append(this.row); host.append(this.el)
    const on = (e: string, f: () => void) => { this.el.addEventListener(e, f, { passive: true }); this.cleanup.push(() => this.el.removeEventListener(e, f)) }
    on('scroll', () => { clearTimeout(this.timer); this.timer = window.setTimeout(this.settle, 130) })
    on('scrollend', () => { clearTimeout(this.timer); this.timer = window.setTimeout(this.settle, 20) })
    on('touchstart', () => { this.touching = true; this.intent = true; this.target = null })
    on('wheel', () => { this.intent = true })
    const up = () => { this.touching = false; clearTimeout(this.timer); this.timer = window.setTimeout(this.settle, 160) }
    on('touchend', up); on('touchcancel', up)
  }
  get position() { return this.pos }

  private make(dom: SectionDom): Entry {
    const wrap = document.createElement('div'); wrap.className = 'paged-sec'
    wrap.append(dom.el)
    return { dom, wrap, pages: 1 }
  }
  private async load(i: number) { return this.make(new SectionDom(await this.content.section(i), this.content, this.own())) }
  private get cols() { return this.m.width > 700 && this.m.width > this.m.height ? 2 : 1 }

  private layout(e: Entry) {
    e.dom.mount()
    const { width: W, height: H, top, bottom } = this.m
    const c = this.cols
    // Long lines are hard to read, so wide screens get wider margins instead.
    const margin = Math.round(Math.max(this.m.margin, (W / c - 680) / 2))
    const st = e.dom.el.style
    const h = H - top - bottom
    e.wrap.style.width = W + 'px'
    const inner = (W - 2 * margin - (c - 1) * 2 * margin) / c
    // iOS ignores a column count of 1 without a width and lays the chapter out as one endless page.
    st.cssText = `position:absolute;left:${margin}px;top:${top}px;width:${W - 2 * margin}px;height:${h}px;columns:${c} ${Math.floor(inner) - 1}px;column-gap:${2 * margin}px;column-fill:auto;--page-h:${h}px`
    const col = inner + 2 * margin
    const n = Math.max(1, Math.round((e.dom.el.scrollWidth + 2 * margin) / col))
    e.pages = Math.max(1, Math.ceil(n / c - 0.01))
    e.wrap.style.width = e.pages * W + 'px'
    e.wrap.querySelectorAll('.snap').forEach((s) => s.remove())
    for (let k = 0; k < e.pages; k++) { const s = document.createElement('i'); s.className = 'snap'; s.style.left = k * W + 'px'; e.wrap.append(s) }
  }
  private startOf(e: Entry) { let n = 0; for (const x of this.items) { if (x === e) return n; n += x.pages } return n }
  private get total() { return this.items.reduce((a, x) => a + x.pages, 0) }
  private pageOf(e: Entry, o: number) {
    if (o <= 0) return 0
    const x = e.dom.rectOf(o).left - e.wrap.getBoundingClientRect().left
    return Math.max(0, Math.min(e.pages - 1, Math.floor((x + 1) / this.m.width)))
  }
  private jump(page: number) {
    this.target = null
    this.lastPage = page; this.intent = false
    this.el.scrollTo({ left: page * this.m.width, behavior: 'instant' })
  }

  async open(p: Position, m: Metrics) {
    this.m = m; this.pos = p
    const e = await this.load(p.s)
    if (this.dead) { e.dom.destroy(); return }
    this.items.forEach((x) => { x.dom.destroy(); x.wrap.remove() })
    this.items = [e]
    this.row.append(e.wrap)
    this.layout(e)
    this.jump(this.pageOf(e, p.o))
    await this.fill()
  }
  /** Re-lays out loaded sections after a settings or size change without touching the position. */
  relayout(m: Metrics) {
    this.m = m
    if (!this.items.length) return
    for (const e of this.items) { e.dom.el.className = this.own() ? 'bk own' : 'bk'; this.layout(e) }
    const e = this.items.find((x) => x.dom.i === this.pos.s) ?? this.items[0]
    this.jump(this.startOf(e) + this.pageOf(e, this.pos.o))
    void this.fill()
  }

  private here(page = Math.round(this.el.scrollLeft / this.m.width)): [Entry, number] {
    let n = page
    for (const e of this.items) { if (n < e.pages) return [e, Math.max(0, n)]; n -= e.pages }
    const l = this.items[this.items.length - 1]
    return [l, l.pages - 1]
  }
  /** Keeps at least two pages (and one whole neighbor) ready on each side. */
  private async fill() {
    if (this.busy) return
    this.busy = true
    try {
      for (;;) {
        const [e, k] = this.here()
        const at = this.startOf(e) + k
        const last = this.items[this.items.length - 1], first = this.items[0]
        const after = this.total - at - 1, before = at
        if (last.dom.i + 1 < this.count && (last === e || after < 3)) {
          const x = await this.load(last.dom.i + 1)
          if (this.dead || this.items[this.items.length - 1] !== last) { x.dom.destroy(); if (this.dead) return; continue }
          this.items.push(x); this.row.append(x.wrap); this.layout(x)
        } else if (first.dom.i > 0 && (first === e || before < 3)) {
          const x = await this.load(first.dom.i - 1)
          if (this.dead || this.items[0] !== first) { x.dom.destroy(); if (this.dead) return; continue }
          await this.quiet()
          if (this.dead || this.items[0] !== first) { x.dom.destroy(); if (this.dead) return; continue }
          const left = this.el.scrollLeft
          this.items.unshift(x); this.row.prepend(x.wrap); this.layout(x)
          this.el.scrollTo({ left: left + x.pages * this.m.width, behavior: 'instant' })
          this.lastPage += x.pages
        } else break
        await new Promise((r) => setTimeout(r))
      }
      await this.quiet()
      if (this.dead) return
      // Drop what is far away; at most the neighbors within reach stay.
      const [e] = this.here()
      const idx = this.items.indexOf(e)
      let right = 0
      for (let j = idx + 1; j < this.items.length; j++) { if (right >= 6 && j > idx + 1) { this.items.splice(j).forEach((x) => { x.dom.destroy(); x.wrap.remove() }); break } right += this.items[j].pages }
      let left = 0, cut = 0
      for (let j = idx - 1; j >= 0; j--) { if (left >= 6 && j < idx - 1) { cut = j + 1; break } left += this.items[j].pages }
      if (cut) {
        const gone = this.items.splice(0, cut)
        const w = gone.reduce((a, x) => a + x.pages, 0)
        const at = this.el.scrollLeft
        gone.forEach((x) => { x.dom.destroy(); x.wrap.remove() })
        this.lastPage -= w
        this.el.scrollTo({ left: at - w * this.m.width, behavior: 'instant' })
      }
    } finally { this.busy = false }
  }
  /** Resolves when no finger is down and the scroller rests on a page. */
  private async quiet() {
    while (!this.dead && (this.touching || this.target !== null || Math.abs(this.el.scrollLeft / this.m.width - Math.round(this.el.scrollLeft / this.m.width)) > 0.02)) await new Promise((r) => setTimeout(r, 60))
  }

  private settle = () => {
    if (this.dead || this.touching || !this.items.length) return
    const f = this.el.scrollLeft / this.m.width
    const page = Math.round(f)
    if (Math.abs(f - page) > 0.02) { this.timer = window.setTimeout(this.settle, 120); return }
    this.target = null
    if (page !== this.lastPage && !this.intent) { this.jump(this.lastPage); return }
    if (page !== this.lastPage) {
      const by = page - this.lastPage
      this.lastPage = page
      const [e, k] = this.here(page)
      this.pos = { s: e.dom.i, o: this.firstOn(e, k) }
      this.onMove(this.pos, by)
    }
    void this.fill()
  }
  private firstOn(e: Entry, k: number) {
    if (k === 0) return 0
    const x = e.wrap.getBoundingClientRect().left + k * this.m.width - 1
    return Math.min(e.dom.find((r) => r.left >= x), Math.max(0, e.dom.length - 1))
  }

  turn(dir: 1 | -1, animate: boolean): boolean {
    const now = this.target ?? Math.round(this.el.scrollLeft / this.m.width)
    const to = now + dir
    if (to < 0 || to >= this.total) return false
    this.target = to; this.intent = true
    this.el.scrollTo({ left: to * this.m.width, behavior: animate ? 'smooth' : 'instant' })
    clearTimeout(this.timer); this.timer = window.setTimeout(this.settle, animate ? 180 : 0)
    return true
  }
  async go(p: Position) {
    this.pos = p
    const e = this.items.find((x) => x.dom.i === p.s)
    if (!e) return this.open(p, this.m)
    this.jump(this.startOf(e) + this.pageOf(e, p.o))
    await this.fill()
  }
  /** [page within section, pages in section] */
  get page(): [number, number] { if (!this.items.length) return [0, 1]; const [e, k] = this.here(this.lastPage); return [k, e.pages] }
  /** Text range visible on the current page, for bookmarks. */
  get visible(): [Position, Position] {
    const [e, k] = this.here(this.lastPage)
    return [{ s: e.dom.i, o: this.firstOn(e, k) }, { s: e.dom.i, o: k + 1 < e.pages ? this.firstOn(e, k + 1) : e.dom.length + 1 }]
  }
  get sections() { return this.items.map((e) => e.dom) }
  destroy() { this.dead = true; clearTimeout(this.timer); this.cleanup.forEach((f) => f()); this.items.forEach((e) => e.dom.destroy()); this.el.remove() }
}
