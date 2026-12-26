import { beforeEach, describe, expect, it, vi } from 'vitest'
import en from '../../proba/texts/en.json'
import pl from '../../proba/texts/pl.json'
import { plan } from '../../proba/plan.ts'
import { add, LIMIT, month, size, used } from '../../proba/meter.ts'
import { RATE, toPcm, trim, wav } from '../../proba/wav.ts'

describe('voice trial', () => {
  it('pieces give back every paragraph exactly and stay readable in one breath', () => {
    for (const { text, lang } of [pl, en]) {
      const ps = plan(text, lang)
      expect(text.map((_, i) => ps.filter((p) => p.para === i).map((p) => p.text).join(''))).toEqual(text)
      ps.forEach((p) => { expect(p.text.trim()).not.toBe(''); expect(p.text.length).toBeLessThanOrEqual(300) })
    }
  })
  it('short sentences join a neighbour, long ones are cut at punctuation', () => {
    expect(plan(['Tak. Nie. Może.'], 'pl')).toHaveLength(1)
    const long = plan(['Szedł powoli przez pusty rynek, ' + 'patrząc na zamknięte sklepy i ciemne okna, '.repeat(9) + 'aż dotarł do domu.'], 'pl')
    expect(long.length).toBeGreaterThan(1); long.slice(0, -1).forEach((p) => expect(p.text).toMatch(/,\s$/))
  })
  it('clips get a common loudness without clipping, and the WAV header matches the data', async () => {
    const tone = (v: number) => Float32Array.from({ length: RATE }, (_, i) => v * Math.sin(i / 9))
    const rms = (a: Int16Array) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length)
    const quiet = toPcm(tone(0.06)), loud = toPcm(tone(0.9))
    expect(Math.abs(20 * Math.log10(rms(quiet) / rms(loud)))).toBeLessThan(1); expect(Math.max(...loud)).toBeLessThan(32767)
    const b = wav([{ pcm: quiet, pause: 0.5 }, { pcm: loud, pause: 0 }]), h = new DataView(await b.arrayBuffer())
    expect(b.size).toBe(44 + 2 * (RATE * 2 + RATE / 2)); expect(h.getUint32(40, true)).toBe(b.size - 44); expect(h.getUint32(24, true)).toBe(RATE)
  })
  it('silence around a clip goes, the speech stays', () => {
    const a = new Float32Array(RATE * 3).fill(0, 0); for (let i = RATE; i < RATE * 2; i++) a[i] = 0.3
    expect(trim(a).length / RATE).toBeCloseTo(1.08, 2); expect(trim(new Float32Array(100))).toHaveLength(100)
  })
  describe('monthly limit', () => {
    const m = new Map<string, string>()
    beforeEach(() => { m.clear(); vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v) }) })
    it('counts characters as Google does and starts over in Pacific time', () => {
      const dec = new Date('2026-12-31T20:00:00Z'), stillDec = new Date('2027-01-01T07:00:00Z'), jan = new Date('2027-01-01T09:00:00Z')
      expect(size('Żółć 🙂')).toBe(6); add(500, dec); add(250, stillDec); expect(used(stillDec)).toBe(750); expect(used(jan)).toBe(0)
      add(10, jan); expect(used(jan)).toBe(10); add(-99, jan); expect(used(jan)).toBe(0); expect(month(stillDec)).not.toBe(month(jan)); expect(LIMIT).toBeLessThan(1_000_000)
    })
    it('a damaged counter does not break the page', () => { m.set('lektor-licznik', '{oops'); expect(used()).toBe(0) })
  })
})
