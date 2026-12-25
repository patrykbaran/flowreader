import DOMPurify from 'dompurify'
import { inlineStyle } from './css'

/** Block-level tags: they separate words and paragraphs even when the markup has no whitespace. */
export const BLOCK = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'UL', 'OL', 'DL', 'DT', 'DD', 'BLOCKQUOTE', 'SECTION', 'ARTICLE',
  'ASIDE', 'HEADER', 'FOOTER', 'FIGURE', 'FIGCAPTION', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'CAPTION', 'PRE', 'HR', 'NAV', 'MAIN', 'ADDRESS', 'CENTER', 'HGROUP'])

const TAGS = ['p', 'div', 'span', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'ul', 'ol', 'dl', 'dt', 'dd', 'blockquote', 'section', 'article', 'aside', 'header', 'footer',
  'figure', 'figcaption', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'colgroup', 'col', 'pre', 'hr', 'nav', 'main', 'address', 'center', 'hgroup', 'br', 'wbr', 'a', 'em', 'i',
  'strong', 'b', 'u', 's', 'del', 'ins', 'small', 'big', 'sub', 'sup', 'cite', 'q', 'code', 'kbd', 'samp', 'var', 'tt', 'abbr', 'dfn', 'mark', 'time', 'bdi', 'bdo', 'ruby', 'rt', 'rp', 'font', 'img',
  'math', 'mi', 'mn', 'mo', 'mrow', 'msup', 'msub', 'msubsup', 'mfrac', 'msqrt', 'mroot', 'mtext', 'mover', 'munder', 'mtable', 'mtr', 'mtd', 'mspace']
const ATTRS = ['class', 'id', 'style', 'lang', 'dir', 'alt', 'title', 'width', 'height', 'colspan', 'rowspan', 'start', 'value', 'type', 'data-src', 'data-href', 'data-ext', 'data-type']

export interface Ctx {
  /** Resolves a link relative to the current document to "path" or "path#fragment". */
  resolve(href: string): string
  size(path: string): { w: number; h: number } | null
}

const XLINK = 'http://www.w3.org/1999/xlink'
const isExternal = (h: string) => /^(https?:|mailto:|tel:)/i.test(h)

function parseBody(source: string): HTMLElement {
  let doc = new DOMParser().parseFromString(source, 'application/xhtml+xml')
  if (doc.querySelector('parsererror') || !doc.querySelector('body')) doc = new DOMParser().parseFromString(source, 'text/html')
  const inert = document.implementation.createHTMLDocument('')
  const body = inert.importNode(doc.querySelector('body')!, true)
  const host = inert.createElement('div')
  host.append(...body.childNodes)
  return host
}

/** Turns untrusted chapter markup into safe, compact, deterministic HTML. */
export function sanitize(source: string, ctx: Ctx): HTMLElement {
  const host = parseBody(source)
  for (const el of host.querySelectorAll('svg')) {
    const im = el.querySelector('image')
    const href = im && (im.getAttribute('href') ?? im.getAttributeNS(XLINK, 'href') ?? im.getAttribute('xlink:href'))
    if (href) { const i = host.ownerDocument.createElement('img'); i.setAttribute('src', href); el.replaceWith(i) } else el.remove()
  }
  for (const el of host.querySelectorAll('*')) {
    const t = el.getAttribute('epub:type') ?? el.getAttribute('role')
    if (t) el.setAttribute('data-type', t.replace('doc-', '').slice(0, 40)); else el.removeAttribute('data-type')
    for (const a of ['data-src', 'data-href', 'data-ext', 'data-goto']) el.removeAttribute(a)
    if (el.localName === 'img') {
      const src = el.getAttribute('src') ?? ''
      if (src && !/^[a-z][a-z0-9+.-]*:/i.test(src)) el.setAttribute('data-src', ctx.resolve(src).split('#')[0]); else { el.remove(); continue }
    }
    if (el.localName === 'a') {
      const h = (el.getAttribute('href') ?? '').trim()
      if (isExternal(h)) el.setAttribute('data-ext', h)
      else if (h && !/^[a-z][a-z0-9+.-]*:/i.test(h)) el.setAttribute('data-href', ctx.resolve(h))
    }
  }
  const clean = DOMPurify.sanitize(host.innerHTML, { ALLOWED_TAGS: TAGS, ALLOWED_ATTR: ATTRS, ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, RETURN_DOM: true,
    FORBID_CONTENTS: ['script', 'style', 'noscript', 'iframe', 'object', 'audio', 'video', 'form', 'template', 'title', 'head'] }) as HTMLElement
  for (const el of clean.querySelectorAll<HTMLElement>('*')) {
    if (el.id) el.id = 'b-' + el.id
    if (el.hasAttribute('class')) {
      const c = (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean).map((x) => 'b-' + x).join(' ')
      if (c) el.setAttribute('class', c); else el.removeAttribute('class')
    }
    const st = el.getAttribute('style')
    if (st !== null) { const s = inlineStyle(st); if (s) el.setAttribute('style', s); else el.removeAttribute('style') }
    if (el.localName === 'img') {
      // Intrinsic size is written into the markup so late image decoding never shifts the text.
      const d = ctx.size(el.dataset.src ?? '')
      el.removeAttribute('width'); el.removeAttribute('height')
      if (d) { el.setAttribute('width', String(d.w)); el.setAttribute('height', String(d.h)) }
    }
  }
  collapse(clean)
  return clean
}

const isBlock = (n: Node | null) => !!n && n.nodeType === 1 && BLOCK.has((n as Element).tagName)
/** NFC text, single spaces, and no whitespace-only nodes next to block boundaries. */
function collapse(root: HTMLElement) {
  root.normalize()
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const drop: Text[] = []
  for (let n = w.nextNode() as Text | null; n; n = w.nextNode() as Text | null) {
    if (n.parentElement?.closest('pre')) { n.data = n.data.normalize('NFC').replace(/\r/g, ''); continue }
    let t = n.data.normalize('NFC').replace(/\u00ad/g, '').replace(/[ \t\r\n\f]+/g, ' ')
    const prev = n.previousSibling, next = n.nextSibling
    if (prev ? isBlock(prev) || prev.nodeName === 'BR' : isBlock(n.parentNode) || n.parentNode === root) t = t.replace(/^ /, '')
    if (next ? isBlock(next) || next.nodeName === 'BR' : isBlock(n.parentNode) || n.parentNode === root) t = t.replace(/ $/, '')
    if (t) n.data = t; else drop.push(n)
  }
  drop.forEach((n) => n.remove())
}

const SOFT = 45_000, HARD = 90_000
/**
 * Splits very long documents at block boundaries (preferably headings) so that no single layout pass
 * has to handle more than about HARD characters.
 */
export function split(root: HTMLElement): HTMLElement[] {
  if ((root.textContent ?? '').length <= HARD) return [root]
  const chain: Element[] = []
  let box: Element = root
  for (;;) {
    const big = [...box.children].find((c) => (c.textContent ?? '').length > (box.textContent ?? '').length * 0.8)
    if (!big || !isBlock(big) || /^(P|TABLE|PRE|UL|OL|H\d)$/.test(big.tagName)) break
    chain.push(big); box = big
  }
  const kids = [...box.childNodes]
  if (kids.length < 4) return [root]
  const groups: Node[][] = [[]]
  let len = 0
  for (const k of kids) {
    const l = (k.textContent ?? '').length
    const heading = k.nodeType === 1 && (/^H[1-4]$/.test((k as Element).tagName) || (/^(DIV|SECTION)$/.test((k as Element).tagName) && !!(k as Element).firstElementChild?.matches('h1,h2,h3')))
    if (len > 0 && ((heading && len > SOFT) || (len + l > HARD && (isBlock(k) || len > HARD * 2)))) { groups.push([]); len = 0 }
    groups[groups.length - 1].push(k); len += l
  }
  if (groups.length === 1) return [root]
  // The first group keeps whatever stood before the split container; the last one keeps what followed it.
  const outs = groups.map((g, gi) => {
    const top = document.createElement('div')
    let at: Element = top, src: Element = root
    for (const c of chain) {
      const clone = c.cloneNode(false) as Element
      if (gi > 0) clone.removeAttribute('id')
      const sibs = [...src.childNodes], idx = sibs.indexOf(c)
      if (gi === 0) at.append(...sibs.slice(0, idx).map((n) => n.cloneNode(true)))
      at.append(clone)
      if (gi === groups.length - 1) at.append(...sibs.slice(idx + 1).map((n) => n.cloneNode(true)))
      src = c; at = clone
    }
    at.append(...g.map((n) => n.cloneNode(true)))
    return top
  })
  return outs
}

export interface Extracted { html: string; text: string; blocks: number[]; kinds: string; skips: number[]; anchors: [string, number][] }

const kindOf = (el: Element | null): string => {
  for (; el; el = el.parentElement) {
    if (/^H[1-6]$/.test(el.tagName)) return 'h'
    if (el.tagName === 'LI') return 'i'
    if (el.tagName === 'P') return 'p'
  }
  return 'p'
}
/** Serializes, re-parses exactly as the reader will, and derives text and structure from that DOM. */
export function extract(root: HTMLElement): Extracted {
  let html = root.innerHTML
  const t = document.createElement('template')
  for (let i = 0; i < 4; i++) { t.innerHTML = html; const again = t.innerHTML; if (again === html) break; html = again }
  t.innerHTML = html
  let text = '', kinds = ''
  const blocks: number[] = [], skips: number[] = [], anchors: [string, number][] = []
  let pending = 'p'
  const visit = (n: Node, skip: boolean) => {
    if (n.nodeType === 3) {
      const d = (n as Text).data
      if (d.trim() && !skip && pending) {
        const k = pending === 'b' ? 'b' : kindOf(n.parentElement)
        if (blocks[blocks.length - 1] !== text.length) { blocks.push(text.length); kinds += k }
        pending = ''
      }
      if (skip) skips.push(text.length, text.length + d.length)
      text += d
      return
    }
    if (n.nodeType !== 1) return
    const el = n as HTMLElement
    if (el.id) anchors.push([el.id.slice(2), text.length])
    if (el.tagName === 'BR') { if (!pending) pending = 'b'; return }
    const b = BLOCK.has(el.tagName)
    const ty = el.dataset.type ?? ''
    // Footnote markers and printed page numbers interrupt RSVP, so they are marked for skipping there.
    const s = skip || /noteref|pagebreak/.test(ty) || (el.tagName === 'SUP' && /^[\s[(]*[\d*†‡]{1,4}[\])\s]*$/.test(el.textContent ?? '')) || el.tagName === 'RT' || el.tagName === 'RP'
    if (b) pending = 'p'
    for (const c of el.childNodes) visit(c, s)
    if (b) pending = 'p'
  }
  for (const c of t.content.childNodes) visit(c, false)
  return { html, text, blocks, kinds, skips, anchors }
}

export const countWords = (t: string) => t.match(/[^\s—–]*[\p{L}\p{N}][^\s—–]*/gu)?.length ?? 0

/** Reads the pixel size from an image header without decoding the image. */
export function imageSize(b: Uint8Array): { w: number; h: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  try {
    if (b[0] === 0x89 && b[1] === 0x50) return { w: v.getUint32(16), h: v.getUint32(20) }
    if (b[0] === 0x47 && b[1] === 0x49) return { w: v.getUint16(6, true), h: v.getUint16(8, true) }
    if (b[0] === 0xff && b[1] === 0xd8) {
      for (let p = 2; p < b.length - 9;) {
        if (b[p] !== 0xff) { p++; continue }
        const m = b[p + 1]
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: v.getUint16(p + 7), h: v.getUint16(p + 5) }
        if (m === 0xff || m === 0xd8 || (m >= 0xd0 && m <= 0xd7)) { p += m === 0xff ? 1 : 2; continue }
        p += 2 + v.getUint16(p + 2)
      }
      return null
    }
    if (b[0] === 0x52 && b[8] === 0x57) {
      const f = String.fromCharCode(b[12], b[13], b[14], b[15])
      if (f === 'VP8X') return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) }
      if (f === 'VP8 ') return { w: v.getUint16(26, true) & 0x3fff, h: v.getUint16(28, true) & 0x3fff }
      if (f === 'VP8L') { const n = v.getUint32(21, true); return { w: (n & 0x3fff) + 1, h: ((n >> 14) & 0x3fff) + 1 } }
    }
    const s = new TextDecoder().decode(b.subarray(0, 2000))
    if (/<svg/i.test(s)) {
      const vb = /viewBox\s*=\s*["']\s*[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(s)
      const w = /<svg[^>]*\swidth\s*=\s*["']([\d.]+)(px)?["']/i.exec(s), h = /<svg[^>]*\sheight\s*=\s*["']([\d.]+)(px)?["']/i.exec(s)
      if (w && h) return { w: +w[1], h: +h[1] }
      if (vb) return { w: Math.round(+vb[1]), h: Math.round(+vb[2]) }
    }
  } catch { /* truncated header */ }
  return null
}
