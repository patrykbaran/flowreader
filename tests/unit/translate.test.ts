import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoredSection } from '../../src/core/types'
import { db, deleteBook } from '../../src/core/db'
import { setGoogleKey } from '../../src/data/google'
import { countTranslated, keepTranslations, keptTranslations, LIMIT, translate, translated } from '../../src/data/translate'
import { TranslatedBook, Translator, units, type TranslatorOptions } from '../../src/reader/translation'

const section = (i: number, parts: [string, string][], skips: number[] = []): StoredSection => {
  let text = ''; const blocks: number[] = []; let kinds = ''
  for (const [k, t] of parts) { blocks.push(text.length); kinds += k; text += t }
  return { bookId: 'b', i, html: '', text, blocks, kinds, skips }
}
const prose = (n: number, seed: number) => Array.from({ length: n }, (_, i): [string, string] => ['p', `Paragraph ${seed}.${i} ` + 'she broke the ice and he went on. '.repeat(4 + (i % 9))])
const upper = async (ts: string[]) => ts.map((t) => t.toUpperCase().replace(/\bHE\b/g, 'ON SAM'))
const make = (secs: StoredSection[], o: Partial<TranslatorOptions> = {}) => new Translator({ load: async (s) => secs[s], translate: upper, kept: async () => new Map(), keep: async () => {}, onReady: () => {}, onTrouble: () => {}, ...o })
const fail = (kind: string) => Object.assign(new Error(kind), { kind })

describe('paragraphs for translation', () => {
  it('keeps verse together, drops footnote numbers and remembers where text comes from', () => {
    const s = section(0, [['h', 'One'], ['p', 'He left.12 She stayed. '], ['b', 'Second line'], ['p', '* * *'], ['p', '  ']], [11, 13])
    expect(units(s)).toEqual([{ o: 0, end: 3, text: 'One', head: true }, { o: 3, end: 37, text: 'He left. She stayed.\nSecond line', head: false }, { o: 37, end: 42, text: '* * *', head: false }])
  })
})

describe('translator queue', () => {
  it('sends each paragraph once, in portions, and never sends ornaments', async () => {
    const secs = [section(0, [...prose(40, 0), ['p', '* * *']])], calls: string[][] = [], keep = vi.fn(async () => {})
    const t = make(secs, { translate: async (x) => { calls.push(x); await new Promise((r) => setTimeout(r, 5)); return upper(x) }, keep })
    const us = (await t.section(0)).units
    await Promise.all([t.fetch(0, us), t.fetch(0, us.slice(3, 9)), t.fetch(0, us)])
    expect(calls.flat()).toHaveLength(40); expect(new Set(calls.flat()).size).toBe(40)
    for (const c of calls) expect(c.join('').length).toBeLessThanOrEqual(4500)
    expect(t.peek(0)!.done.get(us[5].o)).toBe((await upper([us[5].text]))[0]); expect(keep).toHaveBeenCalledTimes(calls.length)
  })
  it('stops after an error only the user can fix, and goes on once it is fixed', async () => {
    let mode = 'fatal', n = 0
    const secs = [section(0, prose(3, 0))], onTrouble = vi.fn()
    const t = make(secs, { translate: async (x) => { n++; if (mode) throw fail(mode); return upper(x) }, onTrouble })
    const us = (await t.section(0)).units
    await expect(t.fetch(0, us)).rejects.toThrow('fatal'); t.want(0, us); await expect(t.fetch(0, us)).rejects.toThrow('fatal')
    expect(n).toBe(1); expect(onTrouble).toHaveBeenCalledExactlyOnceWith('fatal', true)
    mode = ''; t.resume(); await t.fetch(0, us); expect(t.peek(0)!.done.size).toBe(3)
  })
  it('shows the original when Google cannot handle a paragraph', async () => {
    const t = make([section(0, prose(1, 0))], { translate: async () => { throw fail('bad') } }), us = (await t.section(0)).units
    await t.fetch(0, us); expect(t.peek(0)!.done.get(0)).toBe(us[0].text)
  })
})

describe('translated book', () => {
  const secs = [section(0, prose(30, 0)), section(1, [['p', '   ']]), section(2, [['h', 'Two'], ...prose(12, 2)])]
  const metas = secs.map((s) => ({ chars: s.text.length }))
  it('covers every paragraph exactly once', async () => {
    const b = new TranslatedBook(metas, make(secs), true), all: number[][] = []
    for (let v = 0; v < b.count; v++) { const c = await b.load(v); all.push(...c.parts.map((p) => [c.s, p.o])); for (const p of c.parts) expect(c.blocks).toContain(p.a) }
    expect(all).toEqual(secs.flatMap((s, i) => units(s).map((u) => [i, u.o])))
  })
  it('converts places both ways without leaving the word', async () => {
    const b = new TranslatedBook(metas, make(secs), true)
    for (let v = 0; v < b.count; v++) {
      const c = await b.load(v)
      for (const m of c.text.matchAll(/\S{2,}/g)) {
        const back = b.toBookNow(b.toOriginal({ s: v, o: m.index }))!
        expect(back.s).toBe(v); expect(back.o).toBeGreaterThanOrEqual(m.index); expect(back.o).toBeLessThan(m.index + m[0].length)
      }
    }
    const p = await b.toBook({ s: 2, o: 700 }), t = b.place({ ...p, end: p.o + 5 })!
    expect(b.from(2, t.u, t.a)).toEqual(p)
  })
  it('falls back to the original for the eye, but never for the voice', async () => {
    const off = () => make(secs, { translate: async () => { throw fail('later') } })
    await expect(new TranslatedBook(metas, off(), true).load(0)).rejects.toThrow('later')
    const b = new TranslatedBook(metas, off(), false), c = await b.load(0)
    expect(c.translated).toBe(false); expect(c.text).toContain('she broke the ice'); expect(b.place({ s: 0, o: 0, end: 5 })).toBeNull()
  })
})

describe('Google Translate', () => {
  const m = new Map<string, string>(); let sent: { url: string; init: RequestInit }[] = []
  beforeEach(() => {
    m.clear(); sent = []
    vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) })
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => { sent.push({ url, init }); return Response.json({ data: { translations: JSON.parse(init.body as string).q.map((t: string) => ({ translatedText: t.toUpperCase() })) } }) })
  })
  it('keeps the key out of the address, counts characters and stops before the free limit', async () => {
    await expect(translate(['a'], 'en')).rejects.toMatchObject({ kind: 'fatal' })
    setGoogleKey('abc'); expect(await translate(['one', 'two'], 'en')).toEqual(['ONE', 'TWO']); expect(translated()).toBe(6)
    expect(sent[0].url).not.toContain('abc'); expect(JSON.parse(sent[0].init.body as string)).toEqual({ q: ['one', 'two'], target: 'pl', format: 'text', source: 'en' })
    expect(LIMIT).toBeLessThan(500_000); countTranslated(LIMIT); await expect(translate(['a'], 'en')).rejects.toMatchObject({ kind: 'fatal' }); expect(sent).toHaveLength(1)
  })
  it('explains a key without access to the service and gives the characters back', async () => {
    setGoogleKey('abc'); vi.stubGlobal('fetch', async () => Response.json({ error: { details: [{ reason: 'API_KEY_SERVICE_BLOCKED' }] } }, { status: 403 }))
    await expect(translate(['one'], '')).rejects.toThrow('Cloud Translation API'); expect(translated()).toBe(0)
  })
  it('keeps translations with the book', async () => {
    await keepTranslations('b1', 2, [[0, 'a'], [900, 'b']]); await keepTranslations('b1', 3, [[0, 'c']]); await keepTranslations('b2', 2, [[0, 'd']])
    expect([...(await keptTranslations('b1', 2))]).toEqual([[0, 'a'], [900, 'b']])
    await deleteBook('b1'); expect(await (await db()).count('translations')).toBe(1)
  })
})
