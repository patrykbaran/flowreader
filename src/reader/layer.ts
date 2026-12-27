import { BLOCK } from '../book/normalize'
import type { SectionDom } from './dom'
import type { Place, Translator, Unit } from './translation'

interface Item { u: Unit; box: HTMLElement; span: HTMLElement | null; text: Text | null; state: 'on' | 'off' | 'cut' | '' }

/**
 * The translation as a second layer. Each translated paragraph lies exactly over its original, on an opaque
 * background, and only the part above the line is revealed. The original stays in the page underneath, so offsets,
 * positions and highlights keep working, and moving the line never moves the text.
 */
export class Layer {
  private tr: Translator
  private items = new Map<SectionDom, Item[]>()
  /** Everything that has a translation on the page, in reading order. */
  private shown: Item[] = []
  private cur = 0
  /** New paragraphs have no state yet, so the next wipe has to visit all of them. */
  private dirty = false
  constructor(tr: Translator) { this.tr = tr }

  /** Loads what is already known about a section, so that kept translations appear together with the text. */
  prepare(s: number) { return this.tr.section(s).then(() => {}, () => {}) }

  /** Pairs paragraphs with elements. Paragraphs not mounted yet are picked up on a later call. */
  private pair(d: SectionDom): Item[] {
    const list = this.items.get(d) ?? [], us = this.tr.peek(d.i)?.units
    if (!this.items.has(d)) this.items.set(d, list)
    if (!us) return list
    const from = this.seen.get(d) ?? 0
    let k = from
    for (; k < us.length; k++) {
      const [a, b] = d.ends(us[k].o, us[k].end)
      if (!a?.isConnected || !b?.isConnected) break
      const box = this.box(d, a, b, us[k - 1], us[k + 1])
      if (box) list.push({ u: us[k], box, span: null, text: null, state: '' })
    }
    this.seen.set(d, k)
    return list
  }
  private seen = new WeakMap<SectionDom, number>()

  /** The element that holds this paragraph and nothing else; loose text gets one of its own. */
  private box(d: SectionDom, a: Text, b: Text, before?: Unit, after?: Unit): HTMLElement | null {
    let e = a.parentElement!
    while (e !== d.el && !BLOCK.has(e.tagName)) e = e.parentElement!
    if (!e.contains(b)) return null
    const [from, to] = d.within(e), alone = e !== d.el && (!before || before.end <= from) && (!after || after.o >= to)
    if (alone && !/^(TD|TH|TR|TABLE|PRE)$/.test(e.tagName)) return e.querySelector('img,table,math') ? null : e
    if (e.tagName === 'PRE') return null
    const kids = [...e.childNodes], i = kids.findIndex((n) => n.contains(a)), j = kids.findIndex((n) => n.contains(b)), mine = kids.slice(i, j + 1)
    if (mine.some((n) => n instanceof Element && (BLOCK.has(n.tagName) || n.querySelector('img,table,math')))) return null
    const w = document.createElement('div')
    w.className = 'trw'
    kids[i].before(w); w.append(...mine)
    return w
  }

  /** Adds translations that have arrived. `free` says whether an element may change height now. Returns true if anything changed. */
  dress(ds: SectionDom[], free: (top: number) => boolean, fresh: boolean): boolean {
    const add: Item[] = []
    for (const d of ds) {
      const done = this.tr.peek(d.i)?.done
      if (!done) continue
      for (const x of this.pair(d)) {
        if (x.span || !done.has(x.u.o)) continue
        const t = done.get(x.u.o)!
        if (t === x.u.text || !free(x.box.getBoundingClientRect().top)) continue
        add.push(x)
      }
    }
    if (!add.length) return false
    const pads = add.map((x) => { const c = getComputedStyle(x.box); return [c.paddingTop, c.paddingRight, c.paddingBottom, c.paddingLeft].map(parseFloat) })
    add.forEach((x, i) => {
      const el = document.createElement('span')
      el.className = fresh ? 'tr new' : 'tr'; el.lang = 'pl'
      x.text = document.createTextNode(this.tr.peek(ds.find((d) => d.el.contains(x.box))!.i)!.done.get(x.u.o)!)
      el.append(x.text)
      // Footnotes stay within reach, at the end of the paragraph.
      for (const a of x.box.querySelectorAll('a[data-goto]')) if (/^\W*[\d*†‡]{1,4}\W*$/.test(a.textContent ?? '')) { const s = document.createElement('sup'); s.append(a.cloneNode(true)); el.append(' ', s) }
      x.span = el; x.state = ''
      const [t, r, b, l] = pads[i]
      el.style.padding = `${t}px ${r + 6}px ${b}px ${l + 6}px`
      x.box.classList.add('trb'); x.box.append(el)
    })
    this.dirty = true
    this.fit(add)
    this.shown = ds.flatMap((d) => this.items.get(d) ?? []).filter((x) => x.span)
    return true
  }
  /** Makes room for translations longer than the original. */
  private fit(list: Item[]) {
    const h = list.map((x) => x.span!.offsetHeight)
    list.forEach((x, i) => { x.box.style.minHeight = h[i] + 'px' })
  }
  /** After a change of type or width. */
  refit() {
    for (const x of this.shown) x.box.style.minHeight = ''
    this.fit(this.shown)
  }
  /** Call when sections have been added or removed. */
  keep(ds: SectionDom[]) {
    for (const d of this.items.keys()) if (d.dead) this.items.delete(d)
    this.shown = ds.flatMap((d) => this.items.get(d) ?? []).filter((x) => x.span)
  }

  /** Reveals translations above y (screen px). Reads about ten rectangles however long the text is. */
  wipe(y: number) {
    const l = this.shown
    if (!l.length) return
    const rect = (i: number) => l[i].span!.getBoundingClientRect()
    let lo = 0, hi = l.length
    // Most of the time the line is still in the same paragraph.
    const c = Math.min(this.cur, l.length - 1), r = rect(c)
    if (r.top < y && r.bottom >= y) lo = hi = c
    else if (r.bottom < y) lo = c + 1; else hi = c
    while (lo < hi) { const m = (lo + hi) >> 1; if (rect(m).bottom >= y) hi = m; else lo = m + 1 }
    this.cur = lo
    const set = (x: Item, s: Item['state']) => { if (x.state === s) return; x.state = s; x.span!.style.clipPath = ''; x.span!.style.visibility = s === 'off' ? 'hidden' : '' }
    for (let i = lo - 1; i >= 0 && (this.dirty || l[i].state !== 'on'); i--) set(l[i], 'on')
    for (let i = lo + 1; i < l.length && (this.dirty || l[i].state !== 'off'); i++) set(l[i], 'off')
    this.dirty = false
    if (lo >= l.length) return
    const q = rect(lo), cut = q.bottom - y
    if (q.top >= y) set(l[lo], 'off')
    else { l[lo].state = 'cut'; l[lo].span!.style.visibility = ''; l[lo].span!.style.clipPath = `inset(0 0 ${Math.max(0, cut).toFixed(2)}px 0)` }
  }

  /** Paragraphs between two screen heights that still have no translation. */
  missing(ds: SectionDom[], from: number, to: number): [number, Unit[]][] {
    const out: [number, Unit[]][] = []
    for (const d of ds) {
      const done = this.tr.peek(d.i)?.done, list: Unit[] = []
      if (!done) continue
      for (const x of this.pair(d)) {
        if (x.span || done.has(x.u.o)) continue
        const r = x.box.getBoundingClientRect()
        if (r.top > to) break
        if (r.bottom > from) list.push(x.u)
      }
      if (list.length) out.push([d.i, list])
    }
    return out
  }

  private item(d: SectionDom, u: number) { return this.items.get(d)?.find((x) => x.u.o === u && x.text) }
  range(d: SectionDom, p: Place): StaticRange | null {
    const t = this.item(d, p.u)?.text
    return t ? new StaticRange({ startContainer: t, startOffset: Math.min(p.a, t.length), endContainer: t, endOffset: Math.min(p.b, t.length) }) : null
  }
  rect(d: SectionDom, p: Place): { top: number; bottom: number } | null {
    const s = this.range(d, p)
    if (!s) return null
    const r = document.createRange()
    r.setStart(s.startContainer, s.startOffset); r.setEnd(s.endContainer, s.endOffset)
    const { top, bottom } = r.getBoundingClientRect()
    return { top, bottom }
  }
  /** Which translated paragraph a text node belongs to. */
  at(d: SectionDom, n: Node): Unit | null { return this.items.get(d)?.find((x) => x.text === n)?.u ?? null }
  /** Translations of the paragraphs that lie entirely between two offsets. */
  whole(d: SectionDom, a: number, b: number): Range[] {
    return (this.items.get(d) ?? []).filter((x) => x.text && x.u.o >= a && x.u.end <= b).map((x) => { const r = document.createRange(); r.selectNodeContents(x.text!); return r })
  }

  destroy() {
    for (const list of this.items.values()) for (const x of list) if (x.span) { x.span.remove(); x.box.classList.remove('trb'); x.box.style.minHeight = '' }
    this.items.clear(); this.shown = []
  }
}
