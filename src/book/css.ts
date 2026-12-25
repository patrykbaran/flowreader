import type { BookFont } from '../core/types'

/**
 * Publisher CSS is reduced to an allowlist: structure and emphasis survive, while colors, fixed positioning,
 * url() and absolute sizes do not, so themes and reading profiles always win.
 */
const KEEP = new Set(['font-style', 'font-weight', 'font-variant', 'font-variant-caps', 'text-transform', 'text-decoration', 'text-decoration-line',
  'vertical-align', 'float', 'clear', 'list-style-type', 'border-collapse', 'border-spacing', 'white-space', 'letter-spacing', 'direction',
  'margin-left', 'margin-right', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'width', 'max-width',
  'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
  'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style'])
const DISPLAY = /^(none|block|inline|inline-block|list-item|table|table-row|table-cell|table-caption)$/
const SIZES: Record<string, string> = { 'xx-small': '.6em', 'x-small': '.75em', small: '.89em', medium: '1em', large: '1.2em', 'x-large': '1.5em', 'xx-large': '2em' }

const PX: Record<string, number> = { px: 16, pt: 12, pc: 1, in: 1 / 6, cm: 0.423, mm: 4.23 }
/** Absolute lengths become em so they follow the reader's font size. */
export function toEm(v: string) {
  return v.replace(/(-?[\d.]+)(px|pt|pc|in|cm|mm|rem)\b/g, (_, n, u) => (u === 'rem' ? n : +(n / PX[u]).toFixed(3)) + 'em')
}
const unsafe = /url\(|expression|javascript:|@import|var\(|env\(|attr\(/i

export function filterStyle(st: CSSStyleDeclaration): { css: string; family: string } {
  const out: string[] = []
  let family = '', block = false, indent = false
  for (let i = 0; i < st.length; i++) {
    const p = st[i]
    const raw = st.getPropertyValue(p).trim()
    if (!raw || unsafe.test(raw)) continue
    const v = toEm(raw)
    if (p === 'font-family') family = raw
    else if (p === 'margin-top' || p === 'margin-bottom') {
      if (v.startsWith('-') || v === 'auto' || /vh|vw/.test(v)) continue
      const u = /^0(\D|$)/.test(v) && !/[1-9]/.test(v) ? '0px' : v
      if (u !== '0px') block = true
      out.push(`${p}:${u}`, `--m${p === 'margin-top' ? 't' : 'b'}:${u}`)
    } else if (p === 'text-indent') { indent = true; out.push(`--ti:${/^0\D*$/.test(v) ? '0px' : v}`) }
    else if (p === 'text-align') { if (/center|right|end/.test(v)) out.push(`text-align:${v}`) }
    else if (p === 'display') { if (DISPLAY.test(v)) out.push(`display:${v}`) }
    else if (p === 'font-size') out.push(`font-size:${SIZES[v] ?? v}`)
    else if (/^(page-)?break-(before|after)$/.test(p)) { if (/always|page|left|right|column/.test(v)) out.push(`break-${p.endsWith('before') ? 'before' : 'after'}:column`) }
    else if (/^(page-)?break-inside$/.test(p)) { if (/avoid/.test(v)) out.push('break-inside:avoid') }
    else if (KEEP.has(p)) {
      if (/^(margin|padding)/.test(p) && (v.startsWith('-') || /vw|vh/.test(v))) continue
      if (/width/.test(p) && !/border/.test(p) && /vw|vh/.test(v)) continue
      out.push(`${p}:${v}`)
    }
  }
  // A book that spaces paragraphs apart does not also want our default indent.
  if (block && !indent) out.push('--ti:0px')
  return { css: out.join(';'), family }
}

const cls = /(\[[^\]]*\]|"[^"]*"|'[^']*')|([.#])(-?[_a-zA-Z\u00a0-\uffff][\w\u00a0-\uffff-]*)/g
/** Prefixes classes and ids and scopes the selector to book content; null when it targets only the page itself. */
export function scopeSelector(sel: string, scope = '.bk'): string | null {
  const parts = sel.split(/,(?![^(]*\))/).map((s) => s.trim())
  const out: string[] = []
  for (const p of parts) {
    if (/::?(before|after|first-line|selection|marker|hover|active|focus|visited|host|root)/.test(p)) continue
    const s = p.replace(cls, (m, skip, c, n) => (skip ? m : c + 'b-' + n)).replace(/^(html|body)(?![\w-])([.#:[][^\s>+~]*)?\s*>?\s*/i, '').replace(/^body(?![\w-])([.#:[][^\s>+~]*)?\s*>?\s*/i, '')
    if (s) out.push(`${scope} ${s}`)
  }
  return out.length ? out.join(',') : null
}

export function convertCss(text: string, resolve: (url: string) => string): { css: string; fonts: BookFont[] } {
  const sheet = new CSSStyleSheet()
  try { sheet.replaceSync(text.replace(/@import[^;]+;/g, '').replace(/@namespace[^;]+;/g, '')) } catch { return { css: '', fonts: [] } }
  let css = ''
  const fonts: BookFont[] = []
  const walk = (rules: CSSRuleList) => {
    for (const r of rules) {
      if (r instanceof CSSStyleRule) {
        const { css: d, family } = filterStyle(r.style)
        const sel = d && scopeSelector(r.selectorText)
        if (sel) css += `${sel}{${d}}\n`
        const own = family && scopeSelector(r.selectorText, '.bk.own')
        if (own) css += `${own}{font-family:${family.replace(/[{}<;]/g, '')}}\n`
        else if (family && /\bbody\b/.test(r.selectorText)) css += `.bk.own{font-family:${family.replace(/[{}<;]/g, '')}}\n`
      } else if (r instanceof CSSMediaRule) {
        if (matchMedia(r.media.mediaText).matches) walk(r.cssRules)
      } else if (r instanceof CSSFontFaceRule) {
        const g = (p: string) => r.style.getPropertyValue(p).trim()
        const url = /url\(\s*["']?([^"')]+)/.exec(g('src'))?.[1]
        const family = g('font-family').replace(/["']/g, '')
        if (url && family) fonts.push({ family, weight: g('font-weight') || 'normal', style: g('font-style') || 'normal', path: resolve(url) })
      }
    }
  }
  walk(sheet.cssRules)
  return { css, fonts }
}
export function inlineStyle(text: string) {
  const el = document.createElement('i')
  el.style.cssText = text
  return filterStyle(el.style).css
}
