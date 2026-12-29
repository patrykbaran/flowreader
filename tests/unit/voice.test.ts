import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoredSection } from '../../src/core/types'
import { db, deleteBook } from '../../src/core/db'
import { clearRecordings, count, LIMIT, month, recordings, setSpeechKey, size, speak, speechKey, used } from '../../src/data/speech'
import { speechLanguage, speechPlan } from '../../src/reader/speechplan'
import { spoken } from '../../src/reader/spoken'
import { RATE, toPcm, trim, wav } from '../../src/reader/wav'

const section = (paras: string[], kinds = 'p'.repeat(paras.length), skips: number[] = []): StoredSection => {
  const blocks: number[] = []; let text = ''
  for (const p of paras) { blocks.push(text.length); text += p + '\n' }
  return { bookId: 'b', i: 0, html: '', text, blocks, kinds, skips }
}

describe('speech plan', () => {
  const long = 'Szedł powoli przez pusty rynek, ' + 'patrząc na zamknięte sklepy i ciemne okna, '.repeat(9) + 'aż dotarł do domu.'
  it('covers every word once, in order, with exact places in the text', () => {
    const sec = section(['Rozdział pierwszy', 'Tak. Nie. Może.', '— Dokąd idziesz? — spytał św. Jan. — Do domu, bo jest już późno i ciemno.', long], 'hppp')
    const ps = speechPlan(3, sec)
    expect(ps.map((p) => sec.text.slice(p.o, p.end)).join(' ').replace(/\s+/g, ' ')).toBe(sec.text.trim().replace(/\s+/g, ' '))
    ps.forEach((p, i) => { expect(p.s).toBe(3); expect(p.text).toBe(sec.text.slice(p.o, p.end)); expect(p.text.length).toBeLessThanOrEqual(260); if (i) expect(p.o).toBeGreaterThanOrEqual(ps[i - 1].end) })
    expect(ps.filter((p) => p.para)).toHaveLength(4); expect(ps[0].pause).toBeGreaterThan(ps[1].pause); expect(ps[1].text).toBe('Tak. Nie. Może.')
  })
  it('leaves out footnote marks and ornaments, and never cuts a long run of words in the middle of a word', () => {
    const t = 'Pierwsze zdanie12 jest tutaj.', at = t.indexOf('12')
    expect(speechPlan(0, section([t], 'p', [at, at + 2]))[0].text).toBe('Pierwsze zdanie jest tutaj.')
    const o = speechPlan(0, section(['Koniec sceny.', '* * *', 'Nowa scena.'])); expect(o.map((p) => p.text)).toEqual(['Koniec sceny.', 'Nowa scena.']); expect(o[0].pause).toBeGreaterThan(1)
    const words = Array.from({ length: 200 }, (_, i) => 'słowo' + i).join(' '), w = speechPlan(0, section([words]))
    expect(w.length).toBeGreaterThan(2); expect(w.map((p) => p.text).join(' ')).toBe(words)
  })
  it('trusts the text more than the label', () => {
    const pl = 'Wokulski przypomniał sobie, że dziś i jutro hrabina będzie kwestowała przy grobach. '.repeat(9), en = 'Alice was beginning to get very tired of sitting by her sister on the bank. '.repeat(9)
    expect(['', 'en', 'pl-PL'].map((l) => speechLanguage(pl, l))).toEqual(['pl', 'pl', 'pl']); expect(['', 'en-GB', 'pl'].map((l) => speechLanguage(en, l))).toEqual(['en', 'en', 'en'])
    expect(speechLanguage('Es war einmal ein kleines Mädchen. '.repeat(9), 'de')).toBeNull()
  })
})

describe('dashes', () => {
  it('become the pause they stand for', () => {
    const cases: [string, string][] = [
      ['— Dokąd idziesz? — spytał Jan. — Do domu.', 'Dokąd idziesz? spytał Jan. Do domu.'], ['– Nie wiem – odparł.', 'Nie wiem, odparł.'], ['- Tak - rzekł. - Chodź.', 'Tak, rzekł. Chodź.'],
      ['-Tak -rzekł.', 'Tak, rzekł.'], ['— Dobrze, — mruknął.', 'Dobrze, mruknął.'], ['„— Tak” — pomyślał.', '„Tak”, pomyślał.'], ['„Tak.” — Wstał.', '„Tak.” Wstał.'], ['— Ale ja—', 'Ale ja,'], ['Ale ja —!', 'Ale ja!'],
      ['the book—or so she thought--was gone', 'the book, or so she thought, was gone'], ['“But I—” said Alice.', '“But I,” said Alice.'], ['"But I—" said Alice.', '"But I," said Alice.'], ['— 5 złotych — powiedział.', '5 złotych, powiedział.'], ['Koniec — — — dalej', 'Koniec, dalej'], ['w latach 1806 - 07', 'w latach 1806–07'],
    ]
    for (const [a, b] of cases) expect(spoken(a)).toBe(b)
  })
  it('stay where they join words or numbers or mean a minus', () => {
    for (const t of ['biało-czerwony', 'lata 1939–1945', 'strony 10-15', '1914—1918', 'było -5 stopni', '(–12 °C)', '−3', 'dwu- i trzyletni', 'Kraków–Warszawa', 'well-known', 'Zwykłe zdanie.']) expect(spoken(t)).toBe(t)
  })
})

describe('clips', () => {
  it('get a common loudness without clipping, and the WAV header matches the data', async () => {
    const tone = (v: number) => Float32Array.from({ length: RATE }, (_, i) => v * Math.sin(i / 9))
    const rms = (a: Int16Array) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length)
    const quiet = toPcm(tone(0.06)), loud = toPcm(tone(0.9))
    expect(Math.abs(20 * Math.log10(rms(quiet) / rms(loud)))).toBeLessThan(1); expect(Math.max(...loud)).toBeLessThan(32767)
    const b = wav([{ pcm: quiet, pause: 0.5 }, { pcm: loud, pause: 0 }]), h = new DataView(await b.arrayBuffer())
    expect(b.size).toBe(44 + 2 * (RATE * 2 + RATE / 2)); expect(h.getUint32(40, true)).toBe(b.size - 44); expect(h.getUint32(24, true)).toBe(RATE)
  })
  it('lose the silence around them, not the speech', () => {
    const a = new Float32Array(RATE * 3); for (let i = RATE; i < RATE * 2; i++) a[i] = 0.3
    expect(trim(a).length / RATE).toBeCloseTo(1.08, 2); expect(trim(new Float32Array(100))).toHaveLength(100)
  })
})

describe('Google speech', () => {
  const m = new Map<string, string>(), voice = { language: 'pl-PL', name: 'Algieba' }
  let sent: { text: string; init: RequestInit }[] = []
  beforeEach(async () => {
    m.clear(); sent = []
    vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) })
    vi.stubGlobal('OfflineAudioContext', class { async decodeAudioData(b: ArrayBuffer) { return { getChannelData: () => new Float32Array(b.byteLength * 100).fill(0.2) } } })
    vi.stubGlobal('fetch', async (_: string, init: RequestInit) => { sent.push({ text: JSON.parse(init.body as string).input.text, init }); await new Promise((r) => setTimeout(r, 5)); return Response.json({ audioContent: btoa('0123456789') }) })
    await clearRecordings(); setSpeechKey('k')
  })
  const piece = (o: number, text = 'Dzień dobry.') => ({ s: 0, o, end: o + text.length, text })
  it('asks and counts once per sentence, even when asked twice at the same time or after a restart', async () => {
    const [a, b] = await Promise.all([speak('b1', piece(0), voice), speak('b1', piece(0), voice)])
    expect(a.length).toBeGreaterThan(0); expect(b).toEqual(a); expect(sent).toHaveLength(1); expect(used()).toBe(12)
    await vi.waitFor(async () => expect(await recordings()).toBe(10))
    await speak('b1', piece(0), voice); expect(sent).toHaveLength(1); expect(used()).toBe(12)
    await speak('b1', piece(0), { ...voice, name: 'Kore' }); expect(sent).toHaveLength(2)
    const { init } = sent[0]; expect(init.referrerPolicy).toBe('strict-origin'); expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('k')
  })
  it('fetches again only the old recordings that said a dash aloud', async () => {
    const d = await db(), at = (o: number, text: string) => ({ id: ['b1', 'pl-PL-Algieba', 0, o, o + text.length] as [string, string, number, number, number], at: 1, size: 3, data: new Uint8Array(3).buffer })
    const talk = '— Tak — rzekł.', plain = 'Biało-czerwony dom.'
    await d.put('speech', at(0, talk)); await d.put('speech', at(50, plain))
    await speak('b1', piece(50, plain), voice); expect(sent).toHaveLength(0)
    await speak('b1', piece(0, talk), voice); expect(sent.map((x) => x.text)).toEqual(['Tak, rzekł.'])
    await vi.waitFor(async () => expect(await d.count('speech')).toBe(2)); expect(await d.get('speech', at(0, talk).id)).toBeUndefined()
    await speak('b1', piece(0, talk), voice); expect(sent).toHaveLength(1)
  })
  it('recordings go away with their book only', async () => {
    await speak('b1', piece(0), voice); await speak('b2', piece(0), voice); await vi.waitFor(async () => expect(await recordings()).toBe(20))
    await deleteBook('b1'); expect(await (await db()).count('speech')).toBe(1)
  })
  it('stops before the free limit, yet still plays what is recorded', async () => {
    await speak('b1', piece(0), voice); await vi.waitFor(async () => expect(await recordings()).toBe(10)); count(LIMIT)
    await expect(speak('b1', piece(50), voice)).rejects.toMatchObject({ kind: 'fatal' }); expect(sent).toHaveLength(1)
    await expect(speak('b1', piece(0), voice)).resolves.toBeTruthy()
  })
  it('gives characters back after a failed connection', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('Load failed') })
    await expect(speak('b1', piece(9), voice)).rejects.toMatchObject({ kind: 'later' }); expect(used()).toBe(0)
  })
  it('counts characters as Google does and starts over in Pacific time', () => {
    const dec = new Date('2026-12-31T20:00:00Z'), stillDec = new Date('2027-01-01T07:00:00Z'), jan = new Date('2027-01-01T09:00:00Z')
    expect(size('Żółć 🙂')).toBe(6); count(500, dec); count(250, stillDec); expect(used(stillDec)).toBe(750); expect(used(jan)).toBe(0)
    count(10, jan); expect(used(jan)).toBe(10); count(-99, jan); expect(used(jan)).toBe(0); expect(month(stillDec)).not.toBe(month(jan)); expect(LIMIT).toBeLessThan(1_000_000)
    m.set('lektor-licznik', '{oops'); expect(used()).toBe(0)
    setSpeechKey(''); expect(speechKey()).toBe('')
  })
})
