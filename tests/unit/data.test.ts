// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { atFraction, chapterEnd, flushPositions, fraction, healPosition, loadPosition, recoverJournal, savePosition, tocIndex, wordsAt } from '../../src/core/position'
import { base, cleanSettings, createProfile, defaults, deleteProfile, diff, duplicateProfile, listProfiles, orderProfiles, seedProfiles } from '../../src/data/profiles'
import { PAGE_CAP, SessionTracker } from '../../src/data/sessions'
import { computeStats } from '../../src/data/stats'
import { db } from '../../src/core/db'
import { scopeSelector, toEm } from '../../src/book/css'
import { decodeText, paragraphs } from '../../src/book/txt'
import { imageSize } from '../../src/book/normalize'
import { fold } from '../../src/reader/search'
import type { Book, SavedPosition, Session } from '../../src/core/types'

const book = { id: 'b', title: 'T', sections: [{ chars: 100, words: 20, start: 0, startWords: 0 }, { chars: 300, words: 60, start: 100, startWords: 20 }], chars: 400, words: 80,
  toc: [{ title: 'A', s: 0, o: 0, depth: 0 }, { title: 'B', s: 1, o: 0, depth: 0 }, { title: 'C', s: 1, o: 150, depth: 0 }] } as unknown as Book
const pos = (o: Partial<SavedPosition> = {}): SavedPosition => ({ bookId: 'b', s: 1, o: 10, ctx: 'kota', frac: 0.3, mode: 'classic', at: 1, ...o })

describe('position', () => {
  beforeEach(() => localStorage.clear())
  it('converts between fractions and positions', () => {
    for (const f of [0, 0.1, 0.25, 0.5, 0.9]) expect(fraction(book, atFraction(book, f))).toBeCloseTo(f, 2)
    expect(wordsAt(book, { s: 1, o: 150 })).toBe(50); expect(tocIndex(book, { s: 1, o: 149 })).toBe(1); expect(chapterEnd(book, { s: 1, o: 0 })).toMatchObject({ s: 1, o: 150 }); expect(chapterEnd(book, { s: 1, o: 200 })).toEqual({ s: 1, o: 300 })
  })
  it('survives a kill before IndexedDB is written', async () => {
    savePosition(pos({ o: 42, at: 5 }))
    expect(await (await db()).get('positions', 'b')).toBeUndefined()
    expect((await loadPosition('b'))!.o).toBe(42)
    await recoverJournal(['b']); expect((await (await db()).get('positions', 'b'))!.o).toBe(42)
    await flushPositions()
  })
  it('prefers the newer copy and ignores a damaged journal', async () => {
    savePosition(pos({ o: 50, at: 10 })); await flushPositions()
    localStorage.setItem('pos:b', JSON.stringify(pos({ o: 1, at: 2 }))); expect((await loadPosition('b'))!.o).toBe(50)
    localStorage.setItem('pos:b', '{broken'); expect((await loadPosition('b'))!.o).toBe(50)
  })
  it('heals when text moved', async () => {
    const t = ['x'.repeat(100), 'y'.repeat(60) + 'kota' + 'z'.repeat(236)]
    expect(await healPosition(book, pos(), async (s) => t[s])).toEqual({ s: 1, o: 60 })
    expect(await healPosition(book, pos({ ctx: 'brak', frac: 0.5 }), async (s) => t[s])).toEqual(atFraction(book, 0.5))
  })
})

describe('profiles', () => {
  it('rejects damaged values and fills gaps', () => {
    const s = cleanSettings({ size: 900, theme: 'url(x)', bg: 'red;}', rsvpWpm: NaN, font: '"><script>', autoWpm: 300 })
    expect(s).toMatchObject({ size: 40, theme: base.theme, bg: base.bg, rsvpWpm: base.rsvpWpm, font: base.font, autoWpm: 300 })
    expect(cleanSettings({ para: 0 }).indent).toBe(true); expect(cleanSettings({ para: 1 }).indent).toBe(false); expect(cleanSettings({ para: 0, indent: false }).indent).toBe(false)
    defaults.forEach((p) => expect(cleanSettings(p.settings)).toEqual(p.settings))
  })
  it('gives old built-in profiles paragraph spacing once and leaves the rest alone', async () => {
    const d = await db(), old = (id: string, para: number) => ({ id, name: id, order: 0, settings: { ...base, para, size: 23 } })
    for (const p of [old('classic', 0), old('paper', 0.2), old('mine', 0)]) await d.put('profiles', p)
    await seedProfiles()
    const get = async () => Object.fromEntries((await listProfiles()).map((p) => [p.id, p.settings.para]))
    expect(await get()).toEqual({ classic: base.para, paper: 0.2, mine: 0 }); expect((await listProfiles()).every((p) => p.settings.size === 23)).toBe(true)
    await d.put('profiles', old('classic', 0)); await seedProfiles(); expect((await get()).classic).toBe(0)
    await d.clear('profiles'); await d.clear('kv')
  })
  it('creates, duplicates, orders, and keeps the last profile', async () => {
    await seedProfiles(); await seedProfiles(); expect((await listProfiles()).map((p) => p.name)).toEqual(['Classic', 'Paper', 'Night', 'Relax', 'Focus', 'Deep Focus', 'Speed', 'Study'])
    const p = await createProfile(' Mój ', { ...base, size: 30 }), c = await duplicateProfile((await listProfiles())[0])
    let all = await listProfiles(); expect(all[1].id).toBe(c.id); expect(all.at(-1)).toMatchObject({ id: p.id, name: 'Mój' })
    await orderProfiles([all.at(-1)!, ...all.slice(0, -1)]); expect((await listProfiles())[0].id).toBe(p.id)
    for (const x of await listProfiles()) await deleteProfile(x.id)
    expect(await listProfiles()).toHaveLength(1)
    expect(diff(base, { ...base, size: 25, mode: 'rsvp' })).toEqual({ size: 25 })
  })
})

describe('sessions', () => {
  it('counts pages, caps idle time and ignores skimming', () => {
    const t = new SessionTracker(book, 'classic', 200, 0)
    t.start({ s: 0, o: 0 }, 0); t.page({ s: 0, o: 100 }, 6_000); expect(t.value).toMatchObject({ active: 6000, words: 20 })
    t.page({ s: 1, o: 50 }, 6_000 + 3_600_000); expect(t.value.active).toBe(6000 + PAGE_CAP)
    const w = t.value.words; t.page({ s: 1, o: 300 }, 3_607_000); expect(t.value.words).toBe(w)
  })
  it('does not count time in the background', () => {
    const t = new SessionTracker(book, 'classic', 200, 0)
    t.start({ s: 0, o: 0 }, 0); t.suspend(5_000); t.resume(900_000); t.page({ s: 0, o: 100 }, 903_000); expect(t.value.active).toBe(8_000)
  })
  it('computes totals, week and streak', () => {
    const now = new Date(2026, 11, 25, 12), at = (d: number, active: number): Session => ({ id: String(d), bookId: 'b', title: '', mode: 'auto', start: new Date(2026, 11, 25 - d, 9).getTime(), end: 0, active, words: 100, tempo: [] })
    const s = computeStats([at(0, 120_000), at(1, 600_000), at(2, 600_000), at(4, 600_000)], now)
    expect(s).toMatchObject({ today: 120_000, streak: 3, weekMs: 1_920_000 }); expect(s.week[4].ms).toBe(120_000); expect(s.modes.auto.sessions).toBe(4)
  })
})

describe('import helpers', () => {
  it('scopes publisher selectors', () => {
    expect(scopeSelector('p.first, #x > .y')).toBe('.bk p.b-first,.bk #b-x > .b-y'); expect(scopeSelector('body')).toBeNull(); expect(scopeSelector('html body.a p')).toBe('.bk p'); expect(scopeSelector('a:hover')).toBeNull()
  })
  it('makes lengths relative', () => { expect(toEm('16px')).toBe('1em'); expect(toEm('6pt 0')).toBe('0.5em 0'); expect(toEm('2rem')).toBe('2em') })
  it('detects Polish legacy encodings', () => {
    expect(decodeText(new Uint8Array([0x5a, 0x61, 0xbf, 0xf3, 0xb3, 0xe6, 0x20, 0x9c, 0x77, 0x69, 0x61, 0x74]))).toBe('Zażółć świat')
    expect(decodeText(new Uint8Array([0x5a, 0x61, 0xbf, 0xf3, 0xb3, 0xe6, 0x20, 0xb6, 0x77, 0x69, 0x61, 0x74]))).toBe('Zażółć świat')
  })
  it('joins hard-wrapped lines', () => { expect(paragraphs('Ala ma\nkota i psa.\n\nDrugi aka-\npit.')).toEqual(['Ala ma kota i psa.', 'Drugi akapit.']); expect(paragraphs('Raz.\nDwa.')).toEqual(['Raz.', 'Dwa.']) })
  it('reads image sizes', () => { const b = new Uint8Array(30); b.set([0x89, 0x50]); b[19] = 200; b[22] = 1; expect(imageSize(b)).toEqual({ w: 200, h: 256 }); expect(imageSize(new Uint8Array(4))).toBeNull() })
  it('folds accents without changing length', () => { expect(fold('Zażółć ŁÓDŹ')).toBe('zazolc lodz'); expect(fold('ﬁß').length).toBe(2) })
})
