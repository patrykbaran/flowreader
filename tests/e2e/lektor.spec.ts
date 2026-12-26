import type { Page } from '@playwright/test'
import { expect, test } from './helpers'

declare global { interface Window { player: any; sent: { url: string; key: string; body: any; at: number }[]; mode: string; hold: number } }

// Google is never called from tests: a stand-in answers with a one-second tone.
async function google(page: Page, key: string | null = 'test-key') {
  await page.addInitScript((k) => {
    if (k && !sessionStorage.getItem('seeded')) { localStorage.setItem('lektor-klucz', k); sessionStorage.setItem('seeded', '1') }
    const pcm = new Int16Array(24000).map((_, i) => 3000 * Math.sin(i / 9)), h = new DataView(new ArrayBuffer(44)), tag = (o: number, s: string) => [...s].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)))
    tag(0, 'RIFF'); h.setUint32(4, 36 + pcm.byteLength, true); tag(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true)
    h.setUint32(24, 24000, true); h.setUint32(28, 48000, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); tag(36, 'data'); h.setUint32(40, pcm.byteLength, true)
    let bin = ''; for (const b of [...new Uint8Array(h.buffer), ...new Uint8Array(pcm.buffer)]) bin += String.fromCharCode(b)
    const audioContent = btoa(bin)
    window.sent = []; window.mode = 'ok'; window.hold = 30
    window.fetch = async (url, init) => {
      window.sent.push({ url: String(url), key: new Headers(init!.headers).get('x-goog-api-key')!, body: JSON.parse(init!.body as string), at: Date.now() })
      await new Promise((r) => setTimeout(r, window.hold)); init!.signal?.throwIfAborted()
      if (window.mode === 'offline') throw new TypeError('Load failed')
      if (window.mode === 'badkey') return Response.json({ error: { message: 'API key not valid.', details: [{ reason: 'API_KEY_INVALID' }] } }, { status: 400 })
      return Response.json({ audioContent })
    }
  }, key)
  await page.goto('/lektor/')
}
const at = (page: Page) => page.evaluate(() => window.player.current)
const sent = (page: Page) => page.evaluate(() => window.sent.length)

test('voice trial: the key is asked for once, stays out of addresses and can be removed', async ({ page }) => {
  await google(page, null)
  const go = page.locator('.go'); await expect(go).toHaveText('Zapisz klucz'); await expect(page.locator('article')).toBeHidden()
  await page.getByLabel('Klucz API').fill('  abc-123 '); await go.click(); await expect(go).toHaveText('Słuchaj'); expect(await sent(page)).toBe(0)
  await go.click(); await expect.poll(() => at(page)).toBeGreaterThan(0)
  const first = await page.evaluate(() => window.sent[0])
  expect(first.key).toBe('abc-123'); expect(first.url).toBe('https://texttospeech.googleapis.com/v1/text:synthesize')
  expect(first.body.voice).toEqual({ languageCode: 'pl-PL', name: 'pl-PL-Chirp3-HD-Algieba' }); expect(first.body.input.text).toMatch(/^W Wielki Piątek/)
  await page.reload(); await expect(go).toHaveText('Słuchaj')
  page.on('dialog', (d) => d.accept()); await page.getByRole('button', { name: 'Usuń klucz' }).click()
  await expect(page.getByLabel('Klucz API')).toBeVisible(); expect(await page.evaluate(() => localStorage.getItem('lektor-klucz'))).toBeNull()
})

test('voice trial: follows the text, jumps, pauses, and changing the voice or language works', async ({ page }) => {
  await google(page); const go = page.locator('.go')
  await go.click(); await expect(go).toHaveText('Pauza'); await expect.poll(() => at(page)).toBeGreaterThan(1); expect(await page.locator('article .on').count()).toBe(1)
  await page.locator('article span').nth(8).click(); await expect.poll(() => at(page)).toBeGreaterThan(8)
  await go.click(); await expect(go).toHaveText('Słuchaj'); await page.waitForTimeout(300); const p = await at(page), q = await sent(page)
  await page.waitForTimeout(1500); expect(await at(page)).toBe(p); expect(await sent(page)).toBe(q)
  await page.getByLabel('Głos').selectOption('Kore'); expect(await at(page)).toBe(p); await go.click(); await expect.poll(() => at(page)).toBeGreaterThan(p)
  expect(await page.evaluate(() => window.sent.at(-1)!.body.voice.name)).toBe('pl-PL-Chirp3-HD-Kore')
  for (const [i, code] of [['1', 'en-US'], ['2', 'en-GB']]) {
    await page.getByLabel('Język').selectOption(i); await expect(page.locator('article')).toContainText('Alice was beginning'); await go.click(); await expect.poll(() => at(page)).toBeGreaterThan(0)
    expect(await page.evaluate(() => window.sent.at(-1)!.body.voice.languageCode)).toBe(code)
  }
  await page.getByRole('button', { name: 'Wyniki próby' }).click(); await expect(page.locator('pre')).toContainText('Przerwy w czytaniu: 0')
})

test('voice trial: fetches five minutes ahead and no more', async ({ page }) => {
  await google(page); await page.evaluate(() => { window.hold = 0 }); await page.locator('.go').click()
  let last = -1; await expect.poll(async () => { const n = await sent(page), same = n === last; last = n; return same && n > 50 }, { intervals: [900], timeout: 25000 }).toBe(true)
  const ahead = await page.evaluate(() => window.player.ahead); expect(ahead).toBeGreaterThan(200); expect(ahead).toBeLessThan(330)
})

test('voice trial: a wrong key stops with an explanation, a lost connection is retried without skipping', async ({ page }) => {
  await google(page); const go = page.locator('.go')
  await page.evaluate(() => { window.mode = 'badkey' }); await go.click(); await expect(page.getByText('Google nie zna tego klucza', { exact: false }).first()).toBeVisible(); await expect(go).toHaveText('Spróbuj ponownie')
  const n = await sent(page); await page.waitForTimeout(1500); expect(await sent(page)).toBe(n); expect(n).toBeLessThanOrEqual(3)
  const count = () => page.evaluate(() => JSON.parse(localStorage.getItem('lektor-licznik')!).n), before = await count()
  await page.evaluate(() => { window.mode = 'offline' }); await go.click(); await expect(page.getByText('Brak odpowiedzi, próbuję ponownie…')).toBeVisible()
  await expect.poll(count).toBe(before)
  await page.evaluate(() => { window.mode = 'ok' }); await expect.poll(() => at(page), { timeout: 12000 }).toBeGreaterThan(1); expect(await page.evaluate(() => window.player.bad.size)).toBe(0)
})

test('voice trial: stops before the free limit is used up', async ({ page }) => {
  await google(page); await page.evaluate(() => { const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit' }).format(new Date()); localStorage.setItem('lektor-licznik', JSON.stringify({ month, n: 899_990 })) })
  await page.locator('.go').click(); await expect(page.locator('.note')).toContainText('Darmowy limit'); expect(await sent(page)).toBe(0)
})
