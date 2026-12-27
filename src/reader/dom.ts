import type { StoredSection } from '../core/types'
import type { Content } from './content'

const range = document.createRange()

/** One rendered section, with a two-way mapping between text offsets and screen geometry. */
export class SectionDom {
  readonly i: number
  readonly el: HTMLElement
  readonly length: number
  private nodes: Text[] = []
  private starts: number[] = []
  private rest: { box: Element; kids: Node[] } | null = null
  private images: string[] = []
  private content: Content
  dead = false

  constructor(sec: StoredSection, content: Content, own: boolean) {
    this.i = sec.i
    this.content = content
    this.length = sec.text.length
    const t = document.createElement('template')
    t.innerHTML = sec.html
    // Offsets are indexed before mounting: text nodes keep their identity when moved into the page.
    const w = document.createTreeWalker(t.content, NodeFilter.SHOW_TEXT)
    let o = 0
    for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) { this.nodes.push(n); this.starts.push(o); o += n.length }
    for (const im of t.content.querySelectorAll<HTMLImageElement>('img[data-src]')) {
      const p = im.dataset.src!
      im.decoding = 'async'
      this.images.push(p)
      void content.acquire(p).then((u) => { if (u && !this.dead) im.src = u })
    }
    this.el = document.createElement('div')
    this.el.className = own ? 'bk own' : 'bk'
    if (content.book.language) this.el.lang = content.book.language
    let box: Element = this.el
    let kids = [...t.content.childNodes]
    // Descend through wrappers so that content can be mounted a few paragraphs at a time.
    for (;;) {
      if (kids.length !== 1 || kids[0].nodeType !== 1 || !/^(DIV|SECTION|ARTICLE|MAIN)$/.test((kids[0] as Element).tagName)) break
      const inner = kids[0] as Element
      kids = [...inner.childNodes]
      inner.replaceChildren(); box.append(inner); box = inner
    }
    // A publisher's page break before the very first block would leave an empty first page.
    for (let f: Element | undefined | null = kids.find((k): k is Element => k.nodeType === 1); f; f = f.firstElementChild) f.classList.add('first')
    for (let f: Element | null = box; f && f !== this.el; f = f.parentElement) f.classList.add('first')
    this.rest = { box, kids }
    content.live.add(this); content.onLive()
  }

  /** Mounts everything that is left. */
  mount() { if (this.rest) { this.rest.box.append(...this.rest.kids); this.rest = null } }
  /** Mounts roughly `chars` characters more; returns true when complete. */
  mountSome(chars: number): boolean {
    const r = this.rest
    if (!r) return true
    let n = 0, k = 0
    while (k < r.kids.length && n < chars) n += (r.kids[k++].textContent?.length ?? 0) + 40
    r.box.append(...r.kids.splice(0, k))
    if (!r.kids.length) this.rest = null
    return !this.rest
  }
  get complete() { return !this.rest }

  destroy() {
    this.dead = true
    this.content.live.delete(this)
    this.el.remove()
    this.images.forEach((p) => this.content.release(p))
    this.images = []
  }

  private rect(n: Text, k: number, dir: 1 | -1): DOMRect | null {
    for (let c = 0; c < 12 && k >= 0 && k < n.length; c++, k += dir) {
      range.setStart(n, k); range.setEnd(n, k + 1)
      const rs = range.getClientRects()
      if (rs.length) return rs[rs.length - 1]
    }
    return null
  }
  /**
   * First offset whose character rectangle satisfies `ok`, assuming the property is monotonic in reading
   * order. Costs a few dozen rectangle reads regardless of section size.
   */
  find(ok: (r: DOMRect) => boolean): number {
    let lo = 0, hi = this.nodes.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      let m = mid, r: DOMRect | null = null
      for (; m < hi; m++) { r = this.nodes[m].isConnected ? this.rect(this.nodes[m], this.nodes[m].length - 1, -1) : null; if (r) break }
      if (!r || ok(r)) hi = mid; else lo = m + 1
    }
    if (lo >= this.nodes.length) return this.length
    const n = this.nodes[lo]
    let a = 0, b = n.length - 1
    while (a < b) {
      const mid = (a + b) >> 1
      const r = this.rect(n, mid, 1)
      if (!r || ok(r)) b = mid; else a = mid + 1
    }
    while (a < n.length - 1 && /\s/.test(n.data[a])) a++
    return this.starts[lo] + a
  }
  private locate(o: number): [Text, number] | null {
    if (!this.nodes.length) return null
    let lo = 0, hi = this.nodes.length - 1
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.starts[m] <= o) lo = m; else hi = m - 1 }
    return [this.nodes[lo], Math.max(0, Math.min(o - this.starts[lo], this.nodes[lo].length))]
  }
  /** First and last text node of a stretch of text. */
  ends(a: number, b: number): [Text | undefined, Text | undefined] { return [this.locate(a)?.[0], this.locate(Math.max(a, b - 1))?.[0]] }
  /** Offsets covered by an element, without blank text at its edges. */
  within(e: Element): [number, number] {
    const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT)
    let from = -1, to = -1
    for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
      const i = n.data.trim() ? this.nodes.indexOf(n) : -1
      if (i < 0) continue
      if (from < 0) from = this.starts[i]
      to = this.starts[i] + n.data.trimEnd().length
    }
    return [from, to]
  }
  /** Screen rectangle of the first visible character at or after o. */
  rectOf(o: number): DOMRect {
    const at = this.locate(Math.min(o, this.length))
    if (at) {
      let i = this.nodes.indexOf(at[0]), k = at[1]
      if (k >= at[0].length && i === this.nodes.length - 1) k = at[0].length - 1
      for (let c = 0; i < this.nodes.length && c < 30; i++, c++, k = 0) { const r = this.rect(this.nodes[i], k, 1); if (r) return r }
      const r = this.rect(at[0], Math.min(at[1], at[0].length - 1), -1)
      if (r) return r
    }
    return this.el.getBoundingClientRect()
  }
  /** Static, because a live Range would collapse when its nodes are mounted. */
  range(a: number, b: number): StaticRange | null {
    const x = this.locate(a), y = this.locate(Math.max(a, b - 1))
    if (!x || !y) return null
    return new StaticRange({ startContainer: x[0], startOffset: x[1], endContainer: y[0], endOffset: Math.min(y[0].length, y[1] + 1) })
  }
  offsetOf(n: Node, k: number): number | null {
    if (n.nodeType !== 3) { const c = n.childNodes[k] ?? n; const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT); const t = c.nodeType === 3 ? c : w.nextNode(); if (!t) return null; n = t; k = 0 }
    const i = this.nodes.indexOf(n as Text)
    return i < 0 ? null : this.starts[i] + k
  }
}
