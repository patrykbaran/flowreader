import { describe, expect, it } from 'vitest'
import { chunkLength, duration, endsSentence, pivot, tokenAt, tokenize, type Token } from '../../src/reader/tokens'

const tok = (text: string, blocks = [0], kinds = 'p', skips: number[] = []) => tokenize({ text, blocks, kinds, skips })
const words = (t: Token[]) => t.map((x) => x.t.replace(/\u00a0/g, ' '))

describe('tokenize', () => {
  it('keeps exact offsets for every token', () => {
    const text = 'Zażółć gęślą jaźń, a potem — cóż — idź dalej.'
    for (const t of tok(text)) expect(text.slice(t.o, t.end).replace(/\s+/g, ' ')).toBe(t.t.replace(/\u00a0/g, ' '))
  })
  it('joins a dialog dash with the first word and an inner dash with the previous one', () => {
    expect(words(tok('— Dokąd idziesz? — spytał Wokulski. — Do sklepu.'))).toEqual(['— Dokąd', 'idziesz?', '— spytał', 'Wokulski.', '— Do', 'sklepu.'])
    expect(words(tok('Tak — powiedział'))).toEqual(['Tak —', 'powiedział'])
  })
  it('does not end a sentence at abbreviations, initials or lower-case continuation', () => {
    const t = tok('Kupił np. jabłka u dr. Nowaka i J. Kowalskiego. — Co? — spytał. Koniec')
    expect(t.filter((x) => x.pause === 2).map((x) => x.t.replace(/\u00a0/g, ' '))).toEqual(['Kowalskiego.', '— spytał.'])
    expect(endsSentence('r.', 'Potem')).toBe(false)
    expect(endsSentence('dom.”', 'Potem')).toBe(true)
  })
  it('separates words of adjacent blocks without whitespace', () => {
    const t = tok('KoniecPoczątek', [0, 6], 'pp')
    expect(words(t)).toEqual(['Koniec', 'Początek'])
    expect(t[0].pause).toBe(3); expect(t[1].para).toBe(true)
  })
  it('skips footnote markers but keeps the punctuation after them', () => {
    const t = tok('Słowo12, dalej', [0], 'p', [5, 7])
    expect(words(t)[0]).toMatch(/^Słowo ?,$/); expect(words(t)[1]).toBe('dalej'); expect(t[0].pause).toBe(1)
  })
  it('splits joined em dashes and long compounds only', () => {
    expect(words(tok('koniec—początek 1914–1918 biało-czerwony północno-wschodniego'))).toEqual(['koniec—', 'początek', '1914–1918', 'biało-czerwony', 'północno-', 'wschodniego'])
  })
  it('finds the token at any offset', () => {
    const t = tok('Ala ma kota')
    expect([0, 2, 3, 4, 8, 99].map((o) => tokenAt(t, o))).toEqual([0, 0, 1, 1, 2, 2])
  })
  it('handles empty text', () => expect(tok('', [], '')).toEqual([]))
})

describe('pivot', () => {
  it('uses the recognition point and ignores leading punctuation', () => {
    const p = (s: string) => pivot(s)[1]
    expect([p('a'), p('jak'), p('książka'), p('zastanawiać'), p('najprawdopodobniej')]).toEqual(['a', 'a', 'i', 't', 'r'])
    expect(pivot('„Żółw”')).toEqual(['„Ż', 'ó', 'łw”'])
    expect(pivot('—\u00a0Tak')[1]).toBe('a')
  })
  it('always rebuilds the original text', () => { for (const s of ['…', '—', 'e\u0301te', '12,5', 'dwa słowa razem']) expect(pivot(s).join('')).toBe(s) })
})

describe('timing', () => {
  const cfg = { rsvpAdaptive: false, pauseComma: 0.5, pauseSentence: 1, pausePara: 2 }
  it('is exact without adaptation', () => {
    const t = tok('jeden dwa, trzy. Cztery', [0], 'p')
    expect(t.map((x) => duration([x], 600, cfg))).toEqual([100, 150, 200, 300])
  })
  it('gives longer words more time', () => {
    const t = tok('i konstantynopolitańczykowianeczka i')
    expect(duration([t[1]], 300, { ...cfg, rsvpAdaptive: true })).toBeGreaterThan(duration([t[0]], 300, { ...cfg, rsvpAdaptive: true }) * 1.5)
  })
  it('never groups words across a pause', () => {
    const t = tok('raz dwa, trzy cztery')
    expect([chunkLength(t, 0, 3), chunkLength(t, 2, 3)]).toEqual([2, 2])
  })
})
