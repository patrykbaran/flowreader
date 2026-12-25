import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { add, expect, state, test } from './helpers'

// Real public-domain books. They are not part of the repository; see README for how to add them.
const dir = 'tests/fixtures/books/'
const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.epub')) : []
for (const f of files) test(`real book: ${f}`, async ({ page }) => {
  await page.goto('/')
  const t0 = Date.now(); await add(page, f, readFileSync(dir + f)); const imported = Date.now() - t0
  const t1 = Date.now(); await page.locator('.tile').click(); await page.waitForFunction(() => window.reader?.get().ready); const opened = Date.now() - t1
  const r = await page.evaluate(async () => {
    const r = window.reader, b = r.book, out: string[] = [], raf = () => new Promise(requestAnimationFrame)
    // Every section: the DOM text equals the stored text, so offsets are exact everywhere.
    let mismatched = 0, tokens = 0
    for (let s = 0; s < b.sections.length; s++) {
      const x = await r.content.section(s); const d = document.createElement('div'); d.innerHTML = x.html
      if (d.textContent !== x.text) mismatched++
      tokens += x.blocks.length
    }
    const big = b.sections.reduce((m, x, i, a) => (x.chars > a[m].chars ? i : m), 0)
    let t = performance.now(); await r.go({ s: big, o: Math.floor(b.sections[big].chars / 2) }); const go = performance.now() - t
    const p = JSON.stringify(r.get().pos)
    t = performance.now(); r.update({ size: 24 }); await raf(); await raf(); const restyle = performance.now() - t
    await r.setMode('auto'); await r.setMode('rsvp'); const o = r.get().pos.o; await r.setMode('classic')
    return { sections: b.sections.length, toc: b.toc.length, words: b.words, biggest: b.sections[big].chars, mismatched, tokens, go: Math.round(go), restyle: Math.round(restyle), moved: Math.abs(o - JSON.parse(p).o), s: r.get().pos.s === big, lang: b.language, out }
  })
  console.log(f, JSON.stringify({ imported, opened, ...r }))
  expect(r.mismatched).toBe(0); expect(r.toc).toBeGreaterThan(3); expect(r.s).toBe(true); expect(r.moved).toBeLessThan(30); expect(r.words).toBeGreaterThan(20_000)
  expect((await state(page)).frac).toBeGreaterThan(0)
})
