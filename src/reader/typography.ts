import type { ReadingSettings } from '../core/types'
import { base } from '../data/profiles'

export interface FontDef { id: string; name: string; css: string; variable?: boolean }
/** System fonts present on iOS, plus Literata bundled for offline use. */
export const fonts: FontDef[] = [
  { id: 'newyork', name: 'New York', css: 'ui-serif, "New York", "Iowan Old Style", Georgia, serif', variable: true },
  { id: 'literata', name: 'Literata', css: '"Literata Variable", ui-serif, Georgia, serif', variable: true },
  { id: 'charter', name: 'Charter', css: 'Charter, "Bitstream Charter", Georgia, serif' },
  { id: 'iowan', name: 'Iowan', css: '"Iowan Old Style", Palatino, Georgia, serif' },
  { id: 'georgia', name: 'Georgia', css: 'Georgia, serif' },
  { id: 'palatino', name: 'Palatino', css: 'Palatino, "Palatino Linotype", Georgia, serif' },
  { id: 'baskerville', name: 'Baskerville', css: 'Baskerville, Georgia, serif' },
  { id: 'sf', name: 'San Francisco', css: '-apple-system, system-ui, sans-serif', variable: true },
  { id: 'avenir', name: 'Avenir Next', css: '"Avenir Next", Avenir, sans-serif' },
  { id: 'book', name: 'Z książki', css: 'ui-serif, Georgia, serif' },
]
export const fontOf = (id: string) => fonts.find((f) => f.id === id) ?? fonts[0]

export const themes = {
  light: { bg: '#ffffff', text: '#1c1c1e' },
  dark: { bg: '#1c1c1e', text: '#d9d9de' },
  black: { bg: '#000000', text: '#c7c7cc' },
  sepia: { bg: '#f6eedd', text: '#43341f' },
}
export const prefersDark = () => matchMedia('(prefers-color-scheme: dark)').matches
export function colors(s: Pick<ReadingSettings, 'theme' | 'bg' | 'text'>) {
  if (s.theme === 'custom') return { bg: s.bg, text: s.text }
  return themes[s.theme === 'auto' ? (prefersDark() ? 'dark' : 'light') : s.theme]
}
export function isDark(hex: string) {
  const n = parseInt(hex.slice(1), 16)
  return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 < 128
}

export function applyTypography(el: HTMLElement, s: ReadingSettings) {
  const c = colors(s), f = fontOf(s.font)
  const vars: Record<string, string> = {
    '--r-font': f.css, '--r-size': s.size + 'px', '--r-weight': String(s.weight), '--r-line': String(s.line), '--r-letter': s.letter + 'em', '--r-word': s.word + 'em',
    '--r-para': s.para + 'em', '--r-indent': s.indent ? '1' : '0', '--r-align': s.align === 'justify' ? 'justify' : 'start', '--r-hyphens': s.hyphens ? 'auto' : 'manual',
    '--bg': c.bg, '--fg': c.text, '--r-accent': s.accent, '--orp': s.orp, '--r-dim': String(s.dim),
  }
  for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v)
  el.dataset.dark = String(isDark(c.bg))
  return c
}

const canvas = () => document.createElement('canvas').getContext('2d')!
let ctx: CanvasRenderingContext2D | null = null
/** Characters per pixel of height for a page full of text; the reference for constant autoscroll speed. */
export function fullDensity(s: ReadingSettings, width: number, sample: string, perParagraph = 0) {
  ctx ??= canvas()
  ctx.font = `${s.weight} ${s.size}px ${fontOf(s.font).css}`
  const t = sample.replace(/\s+/g, ' ').slice(0, 600) || 'zażółć gęślą jaźń '.repeat(20)
  const spaces = (t.match(/ /g)?.length ?? 0) * s.word * s.size
  const cw = (ctx.measureText(t).width + spaces) / t.length + s.letter * s.size
  // Real paragraphs end mid-line; 0.88 is the typical fill of a prose page.
  const line = (width / cw) * 0.88
  const gap = perParagraph ? s.para / Math.max(1, perParagraph / line) : 0
  return line / (s.size * (s.line + gap))
}
export const layoutKeys: (keyof ReadingSettings)[] = ['font', 'size', 'weight', 'line', 'letter', 'word', 'para', 'indent', 'margin', 'align', 'hyphens', 'header', 'footer', 'flow', 'focus', 'focusPos']
export { base }
