import { expect, test } from './helpers'

declare global { interface Window { player: any; steps?: number } }

// The model needs a real GPU and a 215 MB download, so a stand-in worker answers with short tones at a chosen speed.
const stub = (ms: number, losses = 0) => `
  if (!('gpu' in navigator)) Object.defineProperty(navigator, 'gpu', { value: {}, configurable: true });
  let losses = ${losses};
  window.Worker = class {
    postMessage(m) {
      const say = (d, t) => setTimeout(() => this.onmessage && this.onmessage({ data: d }), t);
      if (m.type === 'load') { say({ type: 'progress', done: 1, total: 2 }, 10); say({ type: 'ready', ms: 900, f16: true, gpu: 'stub' }, 60) }
      if (m.type === 'speak') window.steps = m.steps;
      if (m.type === 'speak' && losses-- > 0) return say({ type: 'lost', reason: 'stub' }, 15);
      if (m.type === 'speak') { const pcm = new Int16Array(24000).map((_, i) => 60 * Math.sin(i / 9)); say({ type: 'clip', id: m.id, key: m.key, pcm, ms: ${ms} }, 15) }
      if (m.type === 'forget') say({ type: 'forgotten' }, 10)
    }
    terminate() { this.onmessage = null }
  }`

test('voice trial: loads on tap, follows the text, jumps, pauses and changes voice', async ({ page }) => {
  await page.addInitScript(stub(100)); await page.goto('/lektor/')
  const go = page.locator('.go'), at = () => page.evaluate(() => window.player.current)
  await expect(go).toHaveText(/Pobierz lektora/); await go.click(); await expect(go).toHaveText('Słuchaj'); await go.click()
  await expect(go).toHaveText('Pauza'); await expect.poll(at).toBeGreaterThan(1)
  expect(await page.locator('article .on').count()).toBe(1)
  await page.locator('article span').nth(8).click(); await expect.poll(at).toBeGreaterThanOrEqual(8); await expect.poll(at).toBeGreaterThan(8)
  await go.click(); await expect(go).toHaveText('Słuchaj'); const p = await at(); await page.waitForTimeout(1500); expect(await at()).toBe(p)
  await go.click(); await expect.poll(at).toBeGreaterThan(p)
  await page.getByLabel('Głos').selectOption('2'); await expect(page.locator('article')).toContainText('Alice was beginning'); expect(await at()).toBe(0); await expect(go).toHaveText('Słuchaj')
  await go.click(); await expect.poll(at).toBeGreaterThan(0); await expect(page.locator('pre')).toContainText('Przerwy w czytaniu: 0')
  await page.getByRole('button', { name: 'Wyniki próby' }).click(); await expect(page.locator('pre')).toBeInViewport()
})

test('voice trial: a slow device waits for a cushion instead of stopping after every sentence', async ({ page }) => {
  await page.addInitScript(stub(1500)); await page.goto('/lektor/')
  const go = page.locator('.go'); await go.click(); await expect(go).toHaveText('Słuchaj'); await go.click()
  await expect.poll(() => page.evaluate(() => window.player.audio.duration)).toBeGreaterThan(12)
})

test('voice trial: a lost graphics card repeats the sentence, and repeated losses stop with a message', async ({ page }) => {
  await page.addInitScript(stub(100, 5)); await page.goto('/lektor/')
  const go = page.locator('.go'), p = () => page.evaluate(() => ({ lost: window.player.stats.lost, at: window.player.current }))
  await go.click(); await expect(go).toHaveText('Spróbuj ponownie'); await expect(page.getByText('Karta graficzna nie nadąża')).toBeVisible()
  await page.waitForTimeout(500); expect(await p()).toEqual({ lost: 3, at: 0 })
  await go.click(); await expect(go).toHaveText('Słuchaj'); await go.click()
  await expect.poll(async () => (await p()).at).toBeGreaterThan(1); expect((await p()).lost).toBe(5)
  expect(await page.evaluate(() => window.player.bad.size)).toBe(0)
})

test('voice trial: works in short bursts once two minutes are ready, and changing the mode keeps the place', async ({ page }) => {
  await page.addInitScript(stub(100)); await page.goto('/lektor/')
  const go = page.locator('.go'), ahead = () => page.evaluate(() => window.player.ahead), at = () => page.evaluate(() => window.player.current)
  await go.click(); await expect(go).toHaveText('Słuchaj'); await expect.poll(ahead).toBeGreaterThan(119)
  await page.waitForTimeout(700); expect(await ahead()).toBeLessThan(125)
  await page.locator('article span').nth(20).click(); await expect.poll(ahead).toBeGreaterThan(119)
  const before = await ahead(); await page.waitForTimeout(3000); expect(await ahead()).toBeLessThan(before + 4)
  expect(await page.evaluate(() => window.steps)).toBe(4); const p = await at(); expect(p).toBeGreaterThanOrEqual(20)
  await page.getByLabel('Tryb').selectOption('8'); await expect.poll(() => page.evaluate(() => window.steps)).toBe(8)
  await expect.poll(at).toBeGreaterThan(p); expect(await at()).toBeLessThan(p + 6); await expect(page.locator('pre')).toContainText('Tryb: dokładny')
})
