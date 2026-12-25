import type { ReadingSettings, StoredSection } from '../core/types'

/** pause: 0 none, 1 comma-like, 2 end of sentence, 3 end of paragraph */
export interface Token { o: number; end: number; t: string; sent: boolean; para: boolean; head: boolean; pause: 0 | 1 | 2 | 3 }

const WORDY = /[\p{L}\p{N}]/u
const DASH = /^[-–—―]+$/
const END = /[.!?…]+["'”’»«)\]]*$/
const COMMA = /[,;:)…—–]["'”’»)\]]*$/
/** Abbreviations that do not end a sentence (Polish, English, a few shared ones). */
const ABBR = new Set(('np tzn tzw tj itd itp m.in dr prof mgr inż ks św ul al gen płk kpt por mjr hr r w s str t tys mln mld zł gr godz min sek ok ur zm wg ww br bm pt pn ' +
  'im pl os nr art ust pkt red tłum przyp jw ang łac fr niem ros mr mrs ms sr jr st vs etc e.g i.e no vol pp p fig ed cf col capt lt sgt rev hon').split(' '))

export function endsSentence(t: string, next: string | undefined): boolean {
  if (!END.test(t)) return false
  const core = t.replace(/^[^\p{L}\p{N}]+/u, '').replace(/["'”’»)\]]+$/, '')
  if (core.endsWith('.') && !core.endsWith('..')) {
    const w = core.slice(0, -1).toLowerCase()
    if (ABBR.has(w) && next && !/^["„“«(]?—/.test(next)) return false
    if (/^\p{Lu}$/u.test(core.slice(0, -1))) return false
  }
  // "Co? — spytał" and "5. grudnia" go on; the next word tells.
  const first = next?.replace(/^[^\p{L}\p{N}]+/u, '')[0]
  return !(first && /\p{Ll}/u.test(first))
}

/** Splits "word—word" and very long hyphenated compounds; everything else stays whole. */
function pieces(w: string): string[] {
  const out = w.split(/(?<=\p{L}["”»)]?[—–])(?=["„«(]?\p{L})/u)
  return out.flatMap((p) => (p.length > 15 ? p.split(/(?<=\p{L}{3}-)(?=\p{L}{3})/u) : [p]))
}

export function tokenize(sec: Pick<StoredSection, 'text' | 'blocks' | 'kinds' | 'skips'>): Token[] {
  const { text, blocks, kinds, skips } = sec
  // Cut points: block starts and the edges of skipped ranges.
  const cuts: { o: number; k: string }[] = blocks.map((o, i) => ({ o, k: kinds[i] }))
  if (!cuts.length || cuts[0].o > 0) cuts.unshift({ o: 0, k: 'p' })
  const segs: { a: number; b: number; k: string; cont: boolean }[] = []
  let si = 0
  for (let i = 0; i < cuts.length; i++) {
    let a = cuts[i].o, cont = false
    const b = cuts[i + 1]?.o ?? text.length
    while (si < skips.length && skips[si] < b) {
      const x = skips[si], y = skips[si + 1]
      if (y > a) { if (x > a) { segs.push({ a, b: x, k: cuts[i].k, cont }); cont = true } a = Math.min(b, y) }
      if (y <= b) si += 2; else break
    }
    if (a < b) segs.push({ a, b, k: cuts[i].k, cont })
  }
  const out: Token[] = []
  let prefix: { o: number; t: string } | null = null
  let para = true, head = false
  for (const g of segs) {
    if (!g.cont) {
      if (prefix) { out.push({ o: prefix.o, end: prefix.o + prefix.t.length, t: prefix.t, sent: true, para, head, pause: 1 }); prefix = null; para = false }
      const last = out[out.length - 1]
      if (g.k === 'b') { if (last && !last.pause) last.pause = 1 } else { if (last) last.pause = 3; para = true }
      head = g.k === 'h'
    }
    const re = /\S+/g
    const slice = text.slice(g.a, g.b)
    for (let m = re.exec(slice); m; m = re.exec(slice)) {
      let o = g.a + m.index
      for (const w of pieces(m[0])) {
        const last = out[out.length - 1]
        if (!WORDY.test(w)) {
          const joined = !para && last && !prefix
          if (DASH.test(w) && (!joined || (END.test(last.t) && !COMMA.test(last.t)))) prefix = { o, t: w }
          else if (joined && w.length <= 3) { last.t += (last.end === o ? '' : '\u00a0') + w; last.end = o + w.length }
          else { out.push({ o, end: o + w.length, t: w, sent: true, para, head, pause: 1 }); para = false }
        } else {
          const p: { o: number; t: string } | null = prefix
          out.push({ o: p?.o ?? o, end: o + w.length, t: p ? p.t + '\u00a0' + w : w, sent: false, para, head, pause: 0 })
          prefix = null; para = false
        }
        o += w.length
      }
    }
  }
  if (prefix) out.push({ o: prefix.o, end: prefix.o + prefix.t.length, t: prefix.t, sent: true, para, head, pause: 1 })
  if (out.length) out[out.length - 1].pause = 3
  let start = true
  for (let i = 0; i < out.length; i++) {
    const t = out[i]
    t.sent = start || t.para
    const fin = t.pause === 3 || endsSentence(t.t, out[i + 1]?.t)
    if (t.pause < 2) t.pause = fin ? 2 : COMMA.test(t.t) || END.test(t.t) || t.pause ? 1 : 0
    start = fin
  }
  return out
}

/** Index of the token at offset o, or the next one when o falls between words. */
export function tokenAt(ts: Token[], o: number) {
  let lo = 0, hi = ts.length
  while (lo < hi) { const m = (lo + hi) >> 1; if (ts[m].end <= o) lo = m + 1; else hi = m }
  return Math.min(lo, ts.length - 1)
}

/** Splits a word into [before, pivot letter, after] around the optimal recognition point. */
export function pivot(text: string): [string, string, string] {
  const letters = [...text.matchAll(/[\p{L}\p{N}]\p{M}*/gu)]
  if (!letters.length) { const c = Math.floor((text.length - 1) / 2); return [text.slice(0, c), text.slice(c, c + 1), text.slice(c + 1)] }
  let k: number
  if (/\p{L}\s+\S*\p{L}/u.test(text.replace(/^[-–—―]+\s/, ''))) {
    const target = text.length * 0.38
    k = letters.reduce((best, l, i) => (Math.abs(l.index - target) < Math.abs(letters[best].index - target) ? i : best), 0)
  } else {
    const n = letters.length
    k = n <= 1 ? 0 : n <= 5 ? 1 : n <= 9 ? 2 : n <= 13 ? 3 : 4
  }
  const m = letters[k]
  return [text.slice(0, m.index), m[0], text.slice(m.index + m[0].length)]
}

/** How many tokens to show together: up to n, never across a pause. */
export function chunkLength(ts: Token[], i: number, n: number) {
  let k = 1
  while (k < n && i + k < ts.length && !ts[i + k - 1].pause && !ts[i + k].para) k++
  return k
}

type Timing = Pick<ReadingSettings, 'rsvpAdaptive' | 'pauseComma' | 'pauseSentence' | 'pausePara'>
export function duration(chunk: Token[], wpm: number, s: Timing): number {
  const base = 60_000 / wpm
  let f = 0
  for (const t of chunk) {
    if (!s.rsvpAdaptive) { f += 1; continue }
    const n = t.t.match(/[\p{L}\p{N}]/gu)?.length ?? 1
    let x = Math.min(1.7, Math.max(0.78, 0.7 + n * 0.05))
    if (/\d/.test(t.t)) x += 0.35
    if (t.head) x *= 1.15
    f += x
  }
  const p = chunk[chunk.length - 1].pause
  return base * (f + (p === 3 ? s.pausePara : p === 2 ? s.pauseSentence : p === 1 ? s.pauseComma : 0))
}
