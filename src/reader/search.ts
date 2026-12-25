import type { Book } from '../core/types'

export interface Hit { s: number; o: number; end: number; before: string; match: string; after: string }
const map: Record<string, string> = { ł: 'l', Ł: 'l', '’': "'", '‘': "'", '”': '"', '„': '"', '“': '"', '\u00a0': ' ' }
/** Case- and accent-insensitive folding that keeps string length, so offsets stay valid. */
export const fold = (s: string) => {
  let out = ''
  for (const c of s) { const f = map[c] ?? c.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); out += f.length === c.length ? f : c }
  return out
}
export async function* search(book: Book, text: (s: number) => Promise<string>, query: string, signal: AbortSignal, max = 200): AsyncGenerator<Hit[]> {
  const q = fold(query.trim())
  if (q.length < 2) return
  let n = 0
  for (let s = 0; s < book.sections.length && n < max; s++) {
    const t = await text(s)
    if (signal.aborted) return
    const f = fold(t), hits: Hit[] = []
    for (let i = f.indexOf(q); i >= 0 && n < max; i = f.indexOf(q, i + q.length)) {
      let a = Math.max(0, i - 36)
      while (a > 0 && a < i && /\S/.test(t[a - 1])) a++
      hits.push({ s, o: i, end: i + q.length, before: t.slice(a, i), match: t.slice(i, i + q.length), after: t.slice(i + q.length, i + q.length + 70) })
      n++
    }
    if (hits.length) yield hits
    if (s % 6 === 5) await new Promise((r) => setTimeout(r))
  }
}
