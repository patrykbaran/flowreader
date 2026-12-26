import { describe, expect, it } from 'vitest'
import en from '../../proba/texts/en.json'
import pl from '../../proba/texts/pl.json'
import { plan } from '../../proba/plan.ts'
import { RATE, toPcm, wav } from '../../proba/wav.ts'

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
})
