import { add, drawn, epub, expect, mid, novel, openBook, prose, ready, state, test } from './helpers'

test('pages turn by tap and swipe area, first page is not blank', async ({ page }) => {
  await add(page, 'n.epub', novel()); await openBook(page, 'Powieść')
  expect((await drawn(page))!.y).toBeLessThan(250)
  await page.mouse.click(385, 450); await page.waitForTimeout(600)
  const a = await state(page); expect(a.page![0]).toBe(1); expect(a.pos.o).toBeGreaterThan(100)
  await page.mouse.click(15, 450); await page.waitForTimeout(600); expect((await state(page)).page![0]).toBe(0)
  // Across a chapter boundary, forwards and back.
  await page.evaluate(() => window.reader.go({ s: 1, o: 0 })); await page.waitForTimeout(300)
  await page.evaluate(() => window.reader.turn(-1)); await page.waitForTimeout(700)
  const b = await state(page); expect(b.pos.s).toBe(0); expect(b.page![0]).toBe(b.page![1] - 1)
  await page.evaluate(() => window.reader.turn(1)); await page.waitForTimeout(700); expect((await state(page)).pos).toEqual({ s: 1, o: 0 })
})

test('the whole book can be paged through without gaps or repeats', async ({ page }) => {
  await add(page, 'n.epub', novel(4, 9)); await openBook(page, 'Powieść')
  const seen = await page.evaluate(async () => {
    const r = window.reader, out: [number, number][] = [[0, 0]]
    for (let i = 0; i < 60; i++) { const k = JSON.stringify(r.get().pos); r.view.turn(1, false); await new Promise((f) => setTimeout(f, 120)); if (JSON.stringify(r.get().pos) === k) break; out.push([r.get().pos.s, r.get().pos.o]) }
    return { out, frac: r.get().frac }
  })
  expect(new Set(seen.out.map(([s]) => s)).size).toBe(4)
  for (let i = 1; i < seen.out.length; i++) expect(seen.out[i][0] > seen.out[i - 1][0] || seen.out[i][1] > seen.out[i - 1][1]).toBe(true)
})

test('one position is shared by all modes and survives a full round trip', async ({ page }) => {
  await add(page, 'n.epub', novel()); await openBook(page, 'Powieść')
  for (const p of [{ s: 0, o: 0 }, { s: 2, o: 3171 }, { s: 4, o: 777 }]) {
    await page.evaluate((q) => window.reader.go(q), p); await page.waitForTimeout(150)
    for (const m of ['auto', 'rsvp', 'classic', 'rsvp', 'auto', 'classic'] as const) {
      await page.evaluate((x) => window.reader.setMode(x), m)
      const s = await state(page); expect(s.mode).toBe(m); expect(s.pos.s).toBe(p.s)
      // RSVP snaps to the start of the word that contains the offset; nothing else may move.
      expect(Math.abs(s.pos.o - p.o)).toBeLessThan(18)
      if (m !== 'rsvp') { const d = (await drawn(page))!; expect(d.x).toBeGreaterThan(0); expect(d.x).toBeLessThan(d.W); expect(d.y).toBeGreaterThan(0); expect(d.y).toBeLessThan(d.H) }
    }
  }
})

test('position does not depend on typography, theme, orientation or profile', async ({ page }) => {
  await add(page, 'n.epub', novel()); await openBook(page, 'Powieść')
  for (const flow of ['paged', 'scroll'] as const) {
    await page.evaluate((f) => window.reader.update({ flow: f }), flow); await page.waitForTimeout(300)
    await page.evaluate(() => window.reader.go({ s: 3, o: 2500 }))
    const changes = [{ size: 32 }, { size: 13 }, { font: 'literata' }, { font: 'sf', weight: 700 }, { margin: 60 }, { line: 2.2 }, { letter: 0.1, word: 0.4, para: 1.5 }, { theme: 'black' }, { align: 'left', hyphens: false }] as const
    for (const c of changes) {
      await page.evaluate((x) => window.reader.update(x as never), c); await page.waitForTimeout(160)
      expect((await state(page)).pos, JSON.stringify(c)).toEqual({ s: 3, o: 2500 })
      const d = (await drawn(page))!; expect(d.x).toBeGreaterThan(0); expect(d.x).toBeLessThan(d.W); expect(d.y).toBeGreaterThan(0); expect(d.y).toBeLessThan(d.H)
    }
    await page.setViewportSize({ width: 874, height: 402 }); await page.waitForTimeout(500)
    let d = (await drawn(page))!; expect(d.x).toBeGreaterThan(0); expect(d.x).toBeLessThan(874); expect(d.y).toBeLessThan(402)
    await page.setViewportSize({ width: 402, height: 874 }); await page.waitForTimeout(500)
    for (const id of ['paper', 'night', 'relax', 'deepfocus', 'study', 'classic']) { await page.evaluate((x) => window.reader.setProfile(x), id); await page.waitForTimeout(150) }
    const p = (await state(page)).pos; expect(p.s).toBe(3); expect(Math.abs(p.o - 2500)).toBeLessThan(18)
    await page.evaluate(() => window.reader.revert())
  }
})

test('a killed app reopens exactly where it was', async ({ page, context }) => {
  await add(page, 'n.epub', novel()); await openBook(page, 'Powieść')
  await page.evaluate(() => window.reader.go({ s: 2, o: 1800 })); await page.evaluate(() => window.reader.turn(1)); await page.waitForTimeout(500)
  const before = (await state(page)).pos
  await page.close({ runBeforeUnload: false })
  const next = await context.newPage(); await next.goto('/'); await openBook(next, 'Powieść')
  expect((await state(next)).pos).toEqual(before)
  // Same for a running autoscroll: at most the last half second is lost.
  await next.evaluate(() => { window.reader.update({ autoWpm: 600 }); return window.reader.setMode('auto') }); await next.evaluate(() => window.reader.play()); await next.waitForTimeout(2500)
  const run = (await state(next)).pos; expect(run.o).toBeGreaterThan(before.o); await next.close({ runBeforeUnload: false })
  const last = await context.newPage(); await last.goto('/'); await openBook(last, 'Powieść')
  const s = await state(last); expect(s.mode).toBe('auto'); expect(s.pos.s).toBe(run.s); expect(s.pos.o).toBeGreaterThanOrEqual(run.o - 5)
})

test('contents, search, bookmarks, notes and footnotes', async ({ page }) => {
  const body = prose(3, 14).map((p) => `<p>${p}</p>`).join('') + '<p>Tu jest niepowtarzalne łóżko<a epub:type="noteref" href="#n1"><sup>1</sup></a> z baśni.</p>'
  await add(page, 'n.epub', epub({ title: 'Notatnik', chapters: [{ title: 'Pierwszy', body: prose(1, 12).map((p) => `<p>${p}</p>`).join('') }, { title: 'Drugi', body: body + '<p id="n1">Treść przypisu.</p>' }] }))
  await openBook(page, 'Notatnik'); await mid(page)
  await page.getByRole('button', { name: 'Spis treści' }).click(); await page.getByRole('button', { name: /^Drugi/ }).click(); await page.waitForTimeout(500)
  expect((await state(page)).pos.s).toBe(1)
  await page.evaluate(() => window.reader.set({ chrome: true })); await page.getByRole('button', { name: 'Dodaj zakładkę' }).click()
  await expect(page.getByRole('button', { name: 'Usuń zakładkę' })).toBeVisible()
  await page.getByRole('button', { name: 'Spis treści' }).click(); await page.getByLabel('Szukaj w książce').fill('LOZKO'); await page.getByRole('button', { name: /łóżko/ }).click(); await page.waitForTimeout(600)
  const p = (await state(page)).pos
  expect(await page.evaluate(async (q) => (await window.reader.sectionText(q.s)).slice(q.o, q.o + 5), p)).toBe('łóżko')
  await page.locator('a[data-type=noteref]').click(); await expect(page.getByText('Treść przypisu.').last()).toBeVisible(); await page.getByRole('button', { name: 'Zamknij' }).click(); await page.waitForTimeout(400)
  // Select a word and attach a note.
  await page.evaluate(() => { const w = document.createTreeWalker([...document.querySelectorAll('.bk p')].find((x) => x.textContent!.includes('łóżko'))!, NodeFilter.SHOW_TEXT); const n = w.nextNode()!; const i = n.textContent!.indexOf('łóżko'); getSelection()!.setBaseAndExtent(n, i, n, i + 5) })
  await page.getByRole('button', { name: 'Notatka', exact: true }).click(); await page.getByLabel('Treść notatki').fill('Moja uwaga'); await page.getByRole('button', { name: 'Zamknij' }).click(); await page.waitForTimeout(400)
  const a = await page.evaluate(() => window.reader.get().annotations.find((x) => x.type === 'highlight')!); expect(a).toMatchObject({ text: 'łóżko', note: 'Moja uwaga', s: 1, o: p.o })
  expect(await page.evaluate(() => CSS.highlights.get('fr-hl')?.size)).toBe(1)
  // Highlights and modes do not disturb each other.
  await page.evaluate(() => window.reader.setMode('auto')); expect(await page.evaluate(() => CSS.highlights.get('fr-hl')?.size)).toBe(1)
})

test('profiles: temporary change, save, revert, create, pin to a book', async ({ page }) => {
  await add(page, 'n.epub', novel(2, 6)); await openBook(page, 'Powieść'); await mid(page)
  await page.getByRole('button', { name: 'Wygląd i ustawienia' }).click(); await page.getByRole('button', { name: 'Większy tekst' }).click(); await page.getByRole('button', { name: 'Zamknij' }).click()
  expect(await state(page)).toMatchObject({ dirty: true, profile: 'Classic' })
  expect(await page.evaluate(() => window.reader.get().profile.settings.size)).toBe(19)
  await page.getByRole('button', { name: /Classic/ }).click(); await page.getByRole('button', { name: 'Zapisz obecny wygląd jako nowy profil' }).click()
  await page.getByRole('textbox', { name: 'Nowy profil' }).fill('Wieczór'); await page.getByRole('alertdialog').getByRole('button', { name: 'Zapisz' }).click()
  await expect.poll(async () => (await state(page)).profile).toBe('Wieczór'); expect(await state(page)).toMatchObject({ dirty: false }); expect((await state(page)).settings.size).toBe(20)
  await page.getByRole('button', { name: /^Night/ }).click(); await expect.poll(async () => (await state(page)).profile).toBe('Night'); await expect(page.getByRole('dialog')).toHaveCount(0); await page.waitForTimeout(400)
  await page.goBack(); await page.waitForTimeout(300); await openBook(page, 'Powieść'); expect((await state(page)).profile).toBe('Night')
  await page.goBack(); await page.waitForTimeout(300)
  await page.getByRole('button', { name: 'Sortowanie i widok' }).click(); await page.getByRole('radio', { name: 'Lista' }).click(); await page.getByRole('button', { name: 'Zamknij' }).click(); await page.waitForTimeout(350)
  await page.getByRole('button', { name: /Szczegóły/ }).click(); await page.getByRole('button', { name: /Profil czytania/ }).click(); await page.getByRole('button', { name: 'Wieczór' }).click(); await page.getByRole('button', { name: 'Zamknij' }).click(); await page.waitForTimeout(350)
  await page.getByRole('button', { name: /^Czytaj/ }).click(); await ready(page); expect((await state(page)).profile).toBe('Wieczór')
})

test('the library keeps its place and nothing scrolls under an open book', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 420 })
  for (const t of ['Pierwsza', 'Druga', 'Trzecia', 'Czwarta', 'Piąta', 'Szósta', 'Siódma']) await add(page, t + '.epub', novel(1, 2, t))
  await page.evaluate(() => scrollTo(0, 260)); const y = await page.evaluate(() => scrollY); expect(y).toBeGreaterThan(100)
  await page.evaluate(() => (document.elementFromPoint(80, 200)!.closest('button') as HTMLElement).click()); await ready(page)
  expect(await page.evaluate(() => { scrollTo(0, 500); return [scrollY, Math.round(document.querySelector('.reader')!.getBoundingClientRect().top), document.querySelector('.reader')!.clientHeight] })).toEqual([0, 0, 420])
  await page.goBack(); await expect(page.locator('.reader')).toHaveCount(0); expect(await page.evaluate(() => scrollY)).toBe(y)
})

test('paragraph indent can be switched on and off', async ({ page }) => {
  await add(page, 'n.epub', novel(2, 6)); await openBook(page, 'Powieść')
  const indent = () => page.evaluate(() => parseFloat(getComputedStyle(document.querySelectorAll('.bk p')[2]).textIndent))
  expect(await indent()).toBe(0)
  await page.evaluate(() => window.reader.set({ chrome: true })); await page.getByRole('button', { name: 'Wygląd i ustawienia' }).click()
  const sw = page.getByLabel('Wcięcia akapitów'); await sw.click(); await expect.poll(indent).toBeGreaterThan(10)
  await sw.click(); await expect.poll(indent).toBe(0)
})

test('page background follows the book theme, custom colors included', async ({ page }) => {
  await add(page, 'n.epub', novel(2, 6)); await openBook(page, 'Powieść')
  for (const [theme, bg, rgb] of [['sepia', '', 'rgb(246, 238, 221)'], ['dark', '', 'rgb(28, 28, 30)'], ['custom', '#f7f3ea', 'rgb(247, 243, 234)']] as const) {
    await page.evaluate(([theme, bg]) => window.reader.update(bg ? { theme, bg } : { theme }), [theme, bg] as const)
    await expect.poll(() => page.evaluate(() => [document.documentElement, document.body, document.querySelector('.reader')!].map((e) => getComputedStyle(e).backgroundColor))).toEqual([rgb, rgb, rgb])
  }
})

test('the voice trial opens next to the installed reader, which stays offline-ready', async ({ page, context }) => {
  await page.goto('/'); await page.evaluate(() => navigator.serviceWorker.ready); await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await page.goto('/lektor/'); await expect(page.getByRole('heading', { name: 'Lektor, próba' })).toBeVisible()
  await context.setOffline(true); await page.goto('/'); await expect(page.getByRole('heading', { name: 'Biblioteka' })).toBeVisible()
})
