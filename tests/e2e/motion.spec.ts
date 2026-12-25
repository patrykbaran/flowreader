import { add, expect, mid, novel, openBook, state, test } from './helpers'

test('autoscroll glides through chapters without jumps', async ({ page }) => {
  // Short chapters and a high tempo cross many boundaries, including loading ahead and trimming behind.
  await add(page, 'n.epub', novel(80, 1)); await openBook(page, 'Powieść')
  await page.evaluate(async () => { window.reader.update({ autoWpm: 1000, size: 24 }); await window.reader.setMode('auto') })
  await page.evaluate(() => window.reader.play()); await page.waitForTimeout(1500)
  const r = await page.evaluate(async () => {
    const v = window.reader.view, steps: { dy: number; dt: number }[] = []
    let last = 0
    let ref = v.items[v.items.length - 1].el as HTMLElement, y = ref.getBoundingClientRect().top
    const seen = new Set<number>()
    await new Promise<void>((done) => {
      const t0 = performance.now()
      const f = (t: number) => {
        // Track one real element on screen; when it goes away, continue with a newer one.
        const n = ref.isConnected ? ref.getBoundingClientRect().top : NaN
        if (last && !Number.isNaN(n)) steps.push({ dy: y - n, dt: t - last })
        seen.add(window.reader.get().pos.s)
        ref = v.items[v.items.length - 1].el; y = ref.getBoundingClientRect().top; last = t
        if (t - t0 < 14_000) requestAnimationFrame(f); else done()
      }
      requestAnimationFrame(f)
    })
    return { steps, sections: seen.size, speed: window.reader.auto!.speed, items: v.items.length }
  })
  const dt = r.steps.map((s) => s.dt).sort((a, b) => a - b), q = (p: number) => dt[Math.floor(dt.length * p)]
  const err = r.steps.slice(2).map((s, i) => Math.abs(s.dy - (r.speed * r.steps[i + 2].dt) / 1000)).sort((a, b) => a - b)
  console.log(`autoscroll: ${r.steps.length} frames, ${r.sections} sections, ${r.speed.toFixed(1)} px/s, frame p50 ${q(0.5)} p95 ${q(0.95)} max ${dt.at(-1)} ms, step error p95 ${err[Math.floor(err.length * 0.95)].toFixed(3)} max ${err.at(-1)!.toFixed(3)} px, loaded ${r.items}`)
  expect(r.sections).toBeGreaterThan(3)
  expect(Math.min(...r.steps.map((s) => s.dy))).toBeGreaterThanOrEqual(-0.05)
  expect(err[Math.floor(err.length * 0.95)]).toBeLessThan(0.4)
  expect(err.at(-1)!).toBeLessThan(2.5)
  expect(q(0.95)).toBeLessThan(22)
  expect(r.items).toBeLessThan(16)
})

test('slow autoscroll moves by fractions of a pixel', async ({ page }) => {
  await add(page, 'n.epub', novel(3, 10)); await openBook(page, 'Powieść')
  await page.evaluate(async () => { window.reader.update({ autoWpm: 60 }); await window.reader.setMode('auto'); window.reader.play() }); await page.waitForTimeout(1500)
  const y = await page.evaluate(async () => { const el = document.querySelector('.bk')!, o: number[] = []; for (let i = 0; i < 120; i++) { await new Promise(requestAnimationFrame); o.push(el.getBoundingClientRect().top) } return o })
  const d = y.slice(1).map((v, i) => y[i] - v)
  expect(d.filter((x) => x > 0.001).length).toBeGreaterThan(105); expect(Math.max(...d)).toBeLessThan(0.5)
})

test('autoscroll gestures: tap pauses, side swipe changes tempo, tempo applies live', async ({ page }) => {
  await add(page, 'n.epub', novel(4, 12)); await openBook(page, 'Powieść')
  await page.evaluate(() => window.reader.setMode('auto')); await page.getByRole('button', { name: 'Czytaj', exact: true }).click(); await page.waitForTimeout(900)
  expect(await state(page)).toMatchObject({ playing: true, chrome: false })
  await page.mouse.move(120, 500); await page.mouse.down(); await page.mouse.move(180, 502, { steps: 5 }); await page.mouse.move(260, 502, { steps: 5 }); await page.mouse.up()
  expect((await state(page)).settings.autoWpm).toBeGreaterThan(260); await page.waitForTimeout(900); expect((await state(page)).playing).toBe(true)
  const a = (await state(page)).pos; await mid(page); await page.waitForTimeout(500)
  const b = await state(page); expect(b).toMatchObject({ playing: false, chrome: true }); await page.waitForTimeout(700)
  expect((await state(page)).pos).toEqual(b.pos); expect(b.pos.o).toBeGreaterThanOrEqual(a.o)
  await mid(page); await page.waitForTimeout(400); expect((await state(page)).playing).toBe(true)
})

test('autoscroll stops at the end of the book and marks it finished', async ({ page }) => {
  await add(page, 'n.epub', novel(2, 3)); await openBook(page, 'Powieść')
  await page.evaluate(async () => { window.reader.update({ autoWpm: 1000 }); await window.reader.go({ s: 1, o: 700 }); await window.reader.setMode('auto'); window.reader.play() })
  await expect.poll(async () => (await state(page)).ended, { timeout: 25_000 }).toBe(true)
  await page.goBack(); await expect(page.getByText('✓')).toBeVisible()
})

test('RSVP keeps the pivot letter still and holds the tempo', async ({ page }) => {
  await add(page, 'n.epub', novel(3, 30)); await openBook(page, 'Powieść')
  await page.evaluate(async () => { window.reader.update({ rsvpWpm: 600, rsvpAdaptive: false, pauseComma: 0, pauseSentence: 0, pausePara: 0 }); await window.reader.setMode('rsvp') })
  await page.evaluate(() => window.reader.play()); await page.waitForTimeout(800)
  const r = await page.evaluate(async () => {
    const c = document.querySelector('.rsvp-c')!, a = document.querySelector('.rsvp-word')!, xs: number[] = [], edges: number[] = [], t0 = performance.now()
    let n = 0
    await new Promise<void>((done) => { const m = new MutationObserver(() => { n++; const q = c.getBoundingClientRect(); xs.push(q.left + q.width / 2); const l = document.querySelector('.rsvp-a')!.getBoundingClientRect(), b = document.querySelector('.rsvp-b')!.getBoundingClientRect(); edges.push(l.left, innerWidth - b.right) }); m.observe(a, { childList: true, subtree: true, characterData: true }); setTimeout(() => { m.disconnect(); done() }, 12_000) })
    return { n, min: Math.min(...xs), max: Math.max(...xs), edge: Math.min(...edges), wpm: n / ((performance.now() - t0) / 60_000) }
  })
  console.log('rsvp', JSON.stringify(r))
  expect(r.max - r.min).toBeLessThan(0.6); expect(r.edge).toBeGreaterThan(4); expect(r.wpm).toBeGreaterThan(588); expect(r.wpm).toBeLessThan(612)
  await mid(page); expect((await state(page)).playing).toBe(false); await expect(page.locator('.ctx b')).toBeVisible()
  const p = (await state(page)).pos; await page.getByRole('button', { name: 'Zdanie wstecz' }).click(); await page.waitForTimeout(150)
  expect((await state(page)).pos.o).toBeLessThan(p.o)
})

test('RSVP stops when the app goes to the background', async ({ page }) => {
  await add(page, 'n.epub', novel(2, 10)); await openBook(page, 'Powieść')
  await page.evaluate(async () => { await window.reader.setMode('rsvp'); window.reader.play() }); await page.waitForTimeout(500)
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')) })
  const a = await state(page); expect(a.playing).toBe(false); await page.waitForTimeout(500); expect((await state(page)).pos).toEqual(a.pos)
})
