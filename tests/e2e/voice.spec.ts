import type { Page } from '@playwright/test'
import { add, epub, expect, mid, novel, openBook, state, test } from './helpers'

declare global { interface Window { sent: { url: string; init: RequestInit; body: any }[]; mode: string; hold: number; long: number } }

// Google is never called from tests: a stand-in answers with a tone.
async function google(page: Page, key: string | null = 'test-key') {
  await page.addInitScript((k) => {
    if (k && !sessionStorage.getItem('seeded')) { localStorage.setItem('lektor-klucz', k); sessionStorage.setItem('seeded', '1') }
    const tone = (sec: number) => {
      const pcm = new Int16Array(24000 * sec).map((_, i) => 3000 * Math.sin(i / 9)), h = new DataView(new ArrayBuffer(44)), tag = (o: number, s: string) => [...s].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)))
      tag(0, 'RIFF'); h.setUint32(4, 36 + pcm.byteLength, true); tag(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true)
      h.setUint32(24, 24000, true); h.setUint32(28, 48000, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); tag(36, 'data'); h.setUint32(40, pcm.byteLength, true)
      let bin = ''; for (const b of [...new Uint8Array(h.buffer), ...new Uint8Array(pcm.buffer)]) bin += String.fromCharCode(b)
      return btoa(bin)
    }
    window.sent = []; window.mode = 'ok'; window.hold = 30; window.long = 1
    let made: [number, string] = [0, '']
    window.fetch = async (url, init) => {
      window.sent.push({ url: String(url), init: init!, body: JSON.parse(init!.body as string) })
      await new Promise((r) => setTimeout(r, window.hold))
      if (window.mode === 'offline') throw new TypeError('Load failed')
      if (window.mode === 'badkey') return Response.json({ error: { message: 'API key not valid.', details: [{ reason: 'API_KEY_INVALID' }] } }, { status: 400 })
      if (made[0] !== window.long) made = [window.long, tone(window.long)]
      return Response.json({ audioContent: made[1] })
    }
  }, key)
}
const sent = (page: Page) => page.evaluate(() => window.sent.length)
const at = async (page: Page) => { const { s, o } = (await state(page)).pos; return s * 1e6 + o }
const listen = async (page: Page) => { await page.evaluate(() => window.reader.setMode('voice')); await page.getByRole('button', { name: 'Słuchaj' }).click() }
/** Screen place of the sentence being heard. */
const heard = (page: Page) => page.evaluate(() => { const r = window.reader, x = r.said; for (const d of r.content.live) if (d.i === x.s) return { top: d.rectOf(x.o).top, bottom: d.rectOf(x.end - 1).bottom, left: d.rectOf(x.o).left, marked: CSS.highlights.get('fr-say')?.size === 1 && getComputedStyle(d.el).webkitUserSelect !== 'none' }; return null })

test('narrator: asks for the key once, reads from the current place and shares it with other modes', async ({ page }) => {
  await google(page, null); await add(page, 'n.epub', novel()); await openBook(page, 'Powieść')
  await page.evaluate(() => window.reader.go({ s: 2, o: 3171 })); await mid(page); await page.getByRole('radio', { name: 'Lektor' }).click()
  await page.getByRole('button', { name: 'Słuchaj' }).click(); await page.getByLabel('Klucz Google').fill('  abc-123 '); expect(await sent(page)).toBe(0)
  await page.getByRole('button', { name: 'Zapisz klucz' }).click(); await expect.poll(async () => (await state(page)).pos.o, { timeout: 9000 }).toBeGreaterThan(3171)
  const s = await state(page); expect(s.pos.s).toBe(2); expect(s.playing).toBe(true); expect(s.chrome).toBe(false); expect((await heard(page))!.marked).toBe(true)
  const first = await page.evaluate(() => { const { url, init, body } = window.sent[0]; return { url, key: (init.headers as any)['x-goog-api-key'], body, ref: init.referrerPolicy } })
  expect(first.key).toBe('abc-123'); expect(first.url).not.toContain('abc'); expect(first.ref).toBe('strict-origin'); expect(first.body.voice).toEqual({ languageCode: 'pl-PL', name: 'pl-PL-Chirp3-HD-Algieba' })
  await mid(page); await expect.poll(async () => (await state(page)).playing).toBe(false); const p = (await state(page)).pos
  await page.getByRole('radio', { name: 'Klasyczny' }).click(); await page.waitForTimeout(500); expect((await state(page)).pos).toEqual(p)
  await page.getByRole('radio', { name: 'Lektor' }).click(); await page.waitForTimeout(300); expect((await state(page)).pos).toEqual(p)
})

test('narrator: the text follows the voice through chapters and stays in sight', async ({ page }) => {
  await google(page); await add(page, 'n.epub', novel(3, 2)); await openBook(page, 'Powieść')
  await page.evaluate(() => { window.long = 0.5; window.reader.update({ voiceRate: 1.5 }) }); await listen(page)
  // iOS leaves the old sentence marked unless the same highlight object is emptied and filled again.
  const mark = await page.evaluateHandle(() => CSS.highlights.get('fr-say'))
  const seen: number[] = []
  for (let i = 0; i < 60 && (await state(page)).pos.s < 2; i++) {
    await page.waitForTimeout(350); seen.push(await at(page)); const h = await heard(page)
    if (h) { expect(h.top).toBeGreaterThan(-60); expect(h.top).toBeLessThan(874 * 0.75) }
  }
  expect((await state(page)).pos.s).toBe(2); expect(await page.evaluate((h) => CSS.highlights.get('fr-say') === h && h!.size === 1, mark)).toBe(true); expect([...seen].sort((a, b) => a - b)).toEqual(seen)
})

test('narrator: tap pauses, tap on a sentence reads from it, buttons step back, scrolling only looks around', async ({ page }) => {
  await google(page); await add(page, 'n.epub', novel()); await openBook(page, 'Powieść'); await page.evaluate(() => { window.long = 4 }); await listen(page)
  await expect.poll(async () => page.evaluate(() => window.reader.voice.audio.currentTime > 1 && window.reader.voice.line.length > 0)).toBe(true)
  await mid(page); await expect(page.getByRole('button', { name: 'Słuchaj' })).toBeVisible(); expect((await state(page)).playing).toBe(false)
  const from = await at(page); await expect(page.getByText('dotknij zdania', { exact: false })).toBeVisible()
  // A sentence lower on the page, below the current one.
  const y = await page.evaluate(() => { const v = window.reader.voice, r = window.reader; const p = v.pieces[v.i + 2]; for (const d of r.content.live) if (d.i === p.s) { const q = d.rectOf(p.o + 3); return { x: q.left + 2, y: q.top + 8, o: p.o } } return null })
  await page.mouse.click(y!.x, y!.y); await expect.poll(async () => (await state(page)).playing).toBe(true); expect((await state(page)).pos.o).toBe(y!.o); expect(await at(page)).toBeGreaterThan(from)
  const here = await at(page); await page.evaluate(() => { const e = window.reader.view.el as HTMLElement; e.dispatchEvent(new Event('wheel')); e.scrollTop += 900 }); await page.waitForTimeout(700); expect((await state(page)).playing).toBe(true); expect(await at(page)).toBeLessThan(here + 400)
  await mid(page); await expect.poll(async () => (await state(page)).playing).toBe(false); await expect(page.getByText('dotknij zdania', { exact: false })).toHaveCount(0)
  const a = await at(page); await page.getByRole('button', { name: 'Zdanie wstecz' }).click(); await page.getByRole('button', { name: 'Zdanie wstecz' }).click(); await expect.poll(() => at(page)).toBeLessThan(a)
  expect((await state(page)).playing).toBe(false)
  // Back across the start of a chapter.
  await page.evaluate(() => window.reader.go({ s: 1, o: 0 })); await page.getByRole('button', { name: 'Akapit wstecz' }).click(); await expect.poll(async () => (await state(page)).pos.s).toBe(0)
})

test('narrator: keeps reading in the background, a recorded sentence is never fetched twice', async ({ page }) => {
  await google(page); await add(page, 'n.epub', novel(1, 3)); await openBook(page, 'Powieść'); await listen(page)
  await expect.poll(async () => (await state(page)).pos.o).toBeGreaterThan(0)
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) })
  const p = await at(page); await page.waitForTimeout(3500); expect((await state(page)).playing).toBe(true); expect(await at(page)).toBeGreaterThan(p)
  // The place reaches the crash-safe journal while the screen is locked.
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pos:' + window.reader.book.id)!).o)).toBe((await state(page)).pos.o)
  const n = await page.evaluate(() => new Set(window.sent.map((x) => x.body.input.text)).size); expect(await sent(page)).toBe(n)
  await page.evaluate(() => { delete (document as any).visibilityState; delete (document as any).hidden; document.dispatchEvent(new Event('visibilitychange')); window.reader.halt() })
  const m = await sent(page); await page.evaluate(() => window.reader.go({ s: 0, o: 0 })); await page.evaluate(() => { window.mode = 'offline' }); await page.evaluate(() => window.reader.play())
  await expect.poll(async () => (await state(page)).pos.o, { timeout: 9000 }).toBeGreaterThan(60); expect(await sent(page)).toBe(m)
})

test('narrator: a wrong key explains itself, a lost connection is retried without skipping, the end is the end', async ({ page }) => {
  await google(page); await add(page, 'n.epub', novel(1, 2)); await openBook(page, 'Powieść')
  await page.evaluate(() => { window.mode = 'badkey' }); await listen(page); await expect(page.getByText('Google nie zna tego klucza', { exact: false })).toBeVisible()
  expect(await sent(page)).toBeLessThanOrEqual(3); expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lektor-licznik')!).n)).toBe(0)
  await page.evaluate(() => { window.mode = 'offline' }); await page.getByRole('button', { name: 'Słuchaj' }).click(); await expect(page.getByText('Brak połączenia, próbuję ponownie…')).toBeVisible()
  await page.evaluate(() => { window.mode = 'ok' }); await expect.poll(async () => (await state(page)).pos.o, { timeout: 12000 }).toBeGreaterThan(0); expect(await page.evaluate(() => window.reader.voice.bad.size)).toBe(0)
  await expect.poll(async () => (await state(page)).ended, { timeout: 25000 }).toBe(true); expect((await state(page)).playing).toBe(false); await expect(page.getByText('Koniec książki')).toBeVisible()
})

test('narrator: accent, voice and usage in settings; unknown languages are refused', async ({ page }) => {
  const en = epub({ title: 'English one', chapters: [{ title: 'One', body: '<p>Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do.</p>'.repeat(6) }] })
  await google(page); await add(page, 'e.epub', en); await openBook(page, 'English one'); await page.evaluate(() => window.reader.setMode('voice'))
  await page.getByRole('button', { name: 'Wygląd i ustawienia' }).click(); await page.getByRole('radio', { name: 'Brytyjski' }).click(); await page.getByLabel('Głos').selectOption('Kore'); await page.getByRole('button', { name: 'Zamknij' }).click(); await page.waitForTimeout(350)
  await page.getByRole('button', { name: 'Słuchaj' }).click(); await expect.poll(() => sent(page)).toBeGreaterThan(0)
  expect(await page.evaluate(() => window.sent[0].body.voice)).toEqual({ languageCode: 'en-GB', name: 'en-GB-Chirp3-HD-Kore' })
  await page.waitForTimeout(1500); await page.goBack(); await expect(page.locator('audio')).toHaveCount(0)
  await page.getByRole('button', { name: 'Ustawienia' }).click(); await page.getByRole('button', { name: 'Lektor' }).click()
  await expect(page.getByText(/z 900.000 znaków/)).toBeVisible(); await expect(page.getByText('około 14 godzin')).toBeVisible()
  await page.getByRole('button', { name: 'Usuń nagrania' }).click(); await page.getByRole('button', { name: 'Usuń', exact: true }).click(); await expect(page.getByText('Brak', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Usuń klucz' }).click(); await page.getByRole('button', { name: 'Usuń', exact: true }).click(); await expect(page.getByLabel('Klucz Google')).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('lektor-klucz'))).toBeNull()
})
