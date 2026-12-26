import type { StoredSection } from '../core/types'
import { tokenize, type Token } from './tokens'

/** What the voice says in one breath, tied to its place in the section text. */
export interface Piece { s: number; o: number; end: number; text: string; pause: number; para: boolean; words: number }

const MIN = 45, MAX = 260, HARD = 420
const len = (t: Token[]) => t[t.length - 1].end - t[0].o

/** Cuts a long sentence at the punctuation nearest its middle, so no piece ends mid-phrase. */
function halve(t: Token[]): Token[][] {
  const n = len(t)
  if (n <= MAX) return [t]
  const inside = (k: number) => t[k].end - t[0].o > MIN && t[t.length - 1].end - t[k].end > MIN
  const at = (ok: (k: number) => boolean) => t.map((_, k) => k).filter((k) => inside(k) && ok(k))
  let cuts = at((k) => t[k].pause > 0)
  // Without punctuation a cut is audible, so it is the last resort.
  if (!cuts.length && n > HARD) cuts = at(() => true)
  if (!cuts.length) return [t]
  const mid = t[0].o + n / 2
  const k = cuts.reduce((a, b) => (Math.abs(t[b].end - mid) < Math.abs(t[a].end - mid) ? b : a)) + 1
  return [...halve(t.slice(0, k)), ...halve(t.slice(k))]
}
const say = (ts: Token[]) => ts.map((t, i) => (i && ts[i - 1].end !== t.o ? ' ' : '') + t.t).join('').replace(/\s+/g, ' ').replace(/ (?=[,.;:!?…])/g, '')

export function speechPlan(s: number, sec: Pick<StoredSection, 'text' | 'blocks' | 'kinds' | 'skips'>): Piece[] {
  const out: Piece[] = [], all = tokenize(sec)
  for (let a = 0, b: number; a < all.length; a = b) {
    for (b = a + 1; b < all.length && !all[b].para; b++);
    const groups: Token[][] = []
    for (const t of all.slice(a, b)) if (t.sent || !groups.length) groups.push([t]); else groups[groups.length - 1].push(t)
    // Very short sentences sound clipped on their own, so they share a breath with a neighbour.
    const joined: Token[][] = []
    for (const g of groups) {
      const last = joined[joined.length - 1]
      if (last && (len(last) < MIN || len(g) < MIN) && len(last) + len(g) <= MAX) last.push(...g); else joined.push([...g])
    }
    let first = true
    const parts = joined.flatMap(halve)
    parts.forEach((g, i) => {
      const text = say(g), end = g[g.length - 1]
      const pause = i < parts.length - 1 ? (end.pause >= 2 ? 0.22 : 0.08) : end.head ? 0.9 : 0.55
      // Ornaments such as "* * *" are heard as a longer silence.
      if (!/[\p{L}\p{N}]/u.test(text)) { if (out.length) out[out.length - 1].pause = 1.2; return }
      out.push({ s, o: g[0].o, end: end.end, text, pause, para: first, words: g.length })
      first = false
    })
  }
  return out
}

/** The language to read in. The text decides, because publishers often label books wrongly; null means the voice cannot read it. */
export function speechLanguage(sample: string, labelled: string): 'pl' | 'en' | null {
  const letters = sample.match(/\p{L}/gu)?.length ?? 0
  if (letters && (sample.match(/[ąćęłńśźż]/giu)?.length ?? 0) / letters > 0.015) return 'pl'
  const l = labelled.toLowerCase().split(/[-_]/)[0]
  if (l === 'pl' && letters < 200) return 'pl'
  return !l || l === 'en' || l === 'pl' || l === 'und' ? 'en' : null
}
