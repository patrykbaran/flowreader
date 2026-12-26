/** Splits a text into the pieces the voice reads in one go. */
export interface Piece { para: number; text: string; pause: number }

const MIN = 45, MAX = 260

/** Cuts a long sentence at the punctuation nearest its middle, so no piece ends mid-phrase. */
function halve(s: string): string[] {
  if (s.length <= MAX) return [s]
  const cuts = [...s.matchAll(/[;:,…]["”»]?\s|\s[—–]\s/g)].map((m) => m.index + (/^\s/.test(m[0]) ? 1 : m[0].length)).filter((i) => i > MIN && i < s.length - MIN)
  if (!cuts.length) return [s]
  const at = cuts.reduce((a, b) => (Math.abs(b - s.length / 2) < Math.abs(a - s.length / 2) ? b : a))
  return [...halve(s.slice(0, at)), ...halve(s.slice(at))]
}

/** Joining the pieces of a paragraph gives the paragraph back exactly. */
export function plan(paragraphs: string[], lang: string): Piece[] {
  const seg = new Intl.Segmenter(lang, { granularity: 'sentence' })
  return paragraphs.flatMap((p, para) => {
    const out: string[] = []
    // Very short sentences sound clipped on their own, so they share a breath with a neighbour.
    for (const { segment } of seg.segment(p)) {
      const last = out.at(-1)
      if (last !== undefined && (last.length < MIN || segment.length < MIN) && last.length + segment.length <= MAX) out[out.length - 1] = last + segment
      else out.push(segment)
    }
    const all = out.flatMap(halve)
    return all.map((text, i) => ({ para, text, pause: i === all.length - 1 ? 0.55 : /[.!?…]["”»]?\s*$/.test(text) ? 0.22 : 0.08 }))
  })
}
