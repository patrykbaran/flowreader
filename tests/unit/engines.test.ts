import { describe, expect, it } from 'vitest'
import { AutoScroll, type AutoTarget } from '../../src/reader/autoscroll'
import { RsvpEngine, type Clock } from '../../src/reader/rsvp'
import { base } from '../../src/data/profiles'
import type { Position, StoredSection } from '../../src/core/types'

/** Virtual 60 Hz display with optional jitter. */
class Fake implements Clock {
  t = 0; q = new Map<number, (t: number) => void>(); id = 0
  now() { return this.t }
  frame(f: (t: number) => void) { this.q.set(++this.id, f); return this.id }
  cancel(i: number) { this.q.delete(i) }
  async run(ms: number, step = () => 1000 / 60) { const end = this.t + ms; while (this.t < end) { this.t += step(); const q = [...this.q.values()]; this.q.clear(); q.forEach((f) => f(this.t)); await Promise.resolve(); await Promise.resolve(); await Promise.resolve() } }
}
const sec = (i: number, text: string): StoredSection => ({ bookId: 'b', i, html: '', text, blocks: [0], kinds: 'p', skips: [] })
const many = (n: number) => Array.from({ length: n }, (_, i) => 'słowo' + (i % 7)).join(' ')

function rsvp(sections: string[], s = {}) {
  const clock = new Fake(), shown: string[] = [], moves: Position[] = []
  let ended = false, words = 0
  const e = new RsvpEngine({ count: sections.length, load: async (i) => sec(i, sections[i]), settings: () => ({ ...base, rsvpAdaptive: false, pauseComma: 0, pauseSentence: 0, pausePara: 0, ...s }), clock,
    onShow: (c) => shown.push(c.map((t) => t.t).join(' ')), onMove: (p, w) => { moves.push(p); words += w }, onState: (_, x) => { ended = x } })
  return { e, clock, shown, moves, get ended() { return ended }, get words() { return words } }
}

describe('RSVP engine', () => {
  for (const wpm of [50, 300, 700, 1500]) it(`holds ${wpm} WPM without drift on an uneven display`, async () => {
    const r = rsvp([many(3000)], { rsvpWpm: wpm })
    await r.e.open({ s: 0, o: 0 }); r.e.play()
    await r.clock.run(2000) // start-up easing
    const w0 = r.words, t0 = r.clock.t
    let k = 0
    await r.clock.run(60_000, () => [16, 17, 17, 16, 33, 8][k++ % 6])
    expect((r.words - w0) / ((r.clock.t - t0) / 60_000)).toBeGreaterThan(wpm * 0.985 - 1) // one word of counting error
    expect((r.words - w0) / ((r.clock.t - t0) / 60_000)).toBeLessThan(wpm * 1.015 + 1)
  })
  it('reads every word once across sections, skipping empty ones, and stops at the end', async () => {
    const r = rsvp(['raz dwa', '', 'trzy cztery'], { rsvpWpm: 600 })
    await r.e.open({ s: 0, o: 0 }); r.e.play(); await r.clock.run(3000)
    expect(r.shown).toEqual(['raz', 'dwa', 'trzy', 'cztery']); expect(r.ended).toBe(true); expect(r.e.playing).toBe(false); expect(r.words).toBe(4)
  })
  it('opens on the exact word and steps back by word, sentence and across sections', async () => {
    const r = rsvp(['Pierwsze zdanie.', 'Drugie jest dłuższe trochę. Trzecie też jest tutaj.'])
    await r.e.open({ s: 1, o: 46 }); expect(r.shown.at(-1)).toBe('tutaj.')
    await r.e.step(-1, 'word'); expect(r.shown.at(-1)).toBe('jest')
    await r.e.step(-1, 'word'); await r.e.step(1, 'word'); await r.e.step(1, 'word')
    await r.e.step(-1, 'sentence'); expect(r.shown.at(-1)).toBe('Trzecie')
    await r.e.step(-1, 'sentence'); expect(r.shown.at(-1)).toBe('Drugie')
    await r.e.step(-1, 'word'); expect(r.shown.at(-1)).toBe('zdanie.')
  })
  it('ramps the tempo up and caps it at the target', async () => {
    const r = rsvp([many(5000)], { rsvpWpm: 600, ramp: true, rampFrom: 0.5, rampSec: 20 })
    await r.e.open({ s: 0, o: 0 }); expect(Math.round(r.e.wpm)).toBe(300); r.e.play()
    await r.clock.run(10_000); expect(r.e.wpm).toBeGreaterThan(420); expect(r.e.wpm).toBeLessThan(470)
    await r.clock.run(15_000); expect(r.e.wpm).toBe(600)
  })
})

describe('Autoscroll engine', () => {
  const make = (over: Partial<AutoTarget> = {}, adaptive = false) => {
    const clock = new Fake(), ys: number[] = []
    let y = 0, wpm = 1200
    const target: AutoTarget = { advance: (d) => { y += d; ys.push(y); return true }, tick: () => ({ s: 0, o: 0 }), density: () => 0.05, finished: false, ...over }
    const a = new AutoScroll({ target, rate: () => wpm / 60, adaptive: () => adaptive, baseline: () => 0.5, onTick: () => {}, onEnd: () => {}, clock })
    return { a, clock, ys, get y() { return y }, set wpm(v: number) { wpm = v } }
  }
  it('covers the same distance at 60 Hz, 120 Hz and with dropped frames', async () => {
    const dist = async (step: () => number) => { const m = make(); m.a.start(); await m.clock.run(2000, step); const y = m.y; await m.clock.run(10_000, step); return m.y - y }
    let k = 0
    const [a, b, c] = [await dist(() => 1000 / 60), await dist(() => 1000 / 120), await dist(() => (k++ % 9 ? 16.7 : 50))]
    expect(a).toBeGreaterThan(398); expect(a).toBeLessThan(402); expect(Math.abs(a - b)).toBeLessThan(1.5); expect(Math.abs(a - c)).toBeLessThan(3)
  })
  it('moves by fractions of a pixel, never backwards, and eases tempo changes', async () => {
    const m = make(); m.wpm = 300; m.a.start(); await m.clock.run(3000)
    m.wpm = 1200; await m.clock.run(1500)
    const d = m.ys.slice(1).map((v, i) => v - m.ys[i])
    expect(Math.min(...d)).toBeGreaterThanOrEqual(0)
    expect(Math.max(...d.slice(1).map((v, i) => Math.abs(v - d[i])))).toBeLessThan(0.06)
  })
  it('adapts within limits', async () => {
    const m = make({ density: () => 0.0001 }, true); m.a.start(); await m.clock.run(5000)
    expect(m.a.speed).toBeCloseTo(40 * 1.8, 0)
  })
  it('stops at the end', async () => { const m = make({ finished: true }); m.a.start(); await m.clock.run(1000); expect(m.a.running).toBe(false) })
})
