import type { Page } from '@playwright/test'
import { expect, test } from './helpers'

test.use({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 2, isMobile: false, hasTouch: false })
const focused = (page: Page) => page.evaluate(() => document.activeElement?.textContent)
const top = (page: Page, text: string) => page.evaluate((t) => [...document.querySelectorAll('.bk p, .bk h1')].find((p) => p.textContent!.startsWith(t))!.getBoundingClientRect().top, text)
const open = async (page: Page) => { await page.goto('/tv/'); await page.locator('.bk p').first().waitFor(); await expect.poll(() => focused(page)).toBe('Czytaj') }

test('tv: the remote alone starts, steers and pauses the text', async ({ page }) => {
  await open(page)
  const y = await top(page, 'W Wielki Piątek')
  await page.keyboard.press('Enter'); await page.waitForTimeout(2500); await expect(page.locator('.bar')).not.toHaveClass(/on/)
  expect(await top(page, 'W Wielki Piątek')).toBeLessThan(y - 15)
  await page.keyboard.press('ArrowUp'); await expect(page.locator('.hud')).toHaveText('210 sł./min')
  // Pressed quickly, every press counts and the text goes on.
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(300)
  const near = await page.evaluate(() => { const ps = [...document.querySelectorAll('.bk p')], i = ps.findIndex((p) => Math.abs(p.getBoundingClientRect().top - 162) < 25); return [i, ps[i]?.textContent!.slice(0, 40)] as [number, string] })
  expect(near[0]).toBeGreaterThanOrEqual(3); await expect(page.locator('.bar')).not.toHaveClass(/on/)
  await page.keyboard.press('Enter'); await expect.poll(() => focused(page)).toBe('Czytaj')
  const still = await top(page, near[1]); await page.waitForTimeout(400); expect(await top(page, near[1])).toBe(still)
  // The same place goes on word by word, and comes back.
  await page.keyboard.press('ArrowRight'); expect(await focused(page)).toBe('RSVP'); await page.keyboard.press('Enter')
  await expect(page.locator('.rsvp-word')).toBeVisible(); await expect(page.locator('.bar')).toHaveClass(/on/); await page.keyboard.press('Enter'); await expect(page.locator('.bk p').first()).toBeVisible()
  expect(Math.abs((await top(page, near[1])) - 162)).toBeLessThan(50)
})

test('tv: text size, RSVP and the result screen', async ({ page }) => {
  await open(page)
  const px = () => page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.bk')!).fontSize)), a = await px()
  await page.getByRole('button', { name: 'Większy tekst' }).click(); await expect.poll(px).toBeGreaterThan(a + 2)
  await page.getByRole('button', { name: 'RSVP' }).click(); await page.locator('.rsvp-word').waitFor()
  const word = () => page.locator('.rsvp-word').textContent(), w = await word()
  await page.getByRole('button', { name: 'Czytaj' }).click(); await page.waitForTimeout(1500); expect(await word()).not.toBe(w); await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Autoscroll' }).click(); await page.locator('.bk p').first().waitFor()
  await page.getByRole('button', { name: 'Wynik' }).click(); await expect(page.locator('.report')).toContainText('Za mało danych'); await expect(page.locator('.report')).toContainText('960 × 540')
  await page.keyboard.press('Escape'); await expect(page.locator('.report')).toBeHidden(); expect(await focused(page)).toBe('Wynik')
})

test('tv: fills a Full HD page the same way and crosses a chapter without a jump', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 }); await open(page)
  expect(await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.bk')!).fontSize))).toBeCloseTo(54, 0)
  for (let i = 0; i < 60; i++) await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  // At 800 words a minute, straight to the end of the first part.
  for (let i = 0; i < 86; i++) await page.keyboard.press('ArrowRight')
  await expect.poll(() => page.locator('.bk').count(), { timeout: 15_000 }).toBeGreaterThan(1)
  const jumps = await page.evaluate(async () => { let last = 0, worst = 0; const p = [...document.querySelectorAll('.bk')].pop()!; for (let i = 0; i < 240; i++) { await new Promise(requestAnimationFrame); const y = p.getBoundingClientRect().top; if (i > 5) worst = Math.max(worst, Math.abs(y - last)); last = y } return worst })
  expect(jumps).toBeLessThan(12)
})

test('tv: keys handed over by the Android app work without the browser pressing buttons itself', async ({ page }) => {
  await page.addInitScript(() => { const w = window as unknown as Record<string, unknown>, log: boolean[] = []; w.awakeLog = log; w.FlowTV = { awake: (on: boolean) => log.push(on) } })
  await open(page)
  // True means that the page left the key alone, which for Back closes the app.
  const key = (k: string, repeat = false) => page.evaluate(([k, repeat]) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k as string, repeat: repeat as boolean, cancelable: true })), [k, repeat] as const)
  const y = await top(page, 'W Wielki Piątek')
  await key('Enter'); await key('Enter', true); await page.waitForTimeout(1500); expect(await top(page, 'W Wielki Piątek')).toBeLessThan(y - 5)
  expect(await key('GoBack')).toBe(false); await expect(page.locator('.bar')).toHaveClass(/on/)
  for (let i = 0; i < 6; i++) await key('ArrowRight')
  await key('Enter'); await expect(page.locator('.report')).toBeVisible(); expect(await key('GoBack')).toBe(false); await expect(page.locator('.report')).toBeHidden()
  await key('Enter'); await expect(page.locator('.report')).toBeVisible(); await key('Enter'); await expect(page.locator('.report')).toBeHidden()
  await key('MediaPlayPause'); await expect(page.locator('.bar')).not.toHaveClass(/on/); await key('MediaPlayPause'); await expect(page.locator('.bar')).toHaveClass(/on/)
  expect(await key('GoBack')).toBe(true); expect(await page.evaluate(() => (window as unknown as { awakeLog: boolean[] }).awakeLog.filter((v, i, a) => v !== a[i - 1]))).toEqual([true, false, true, false])
})
