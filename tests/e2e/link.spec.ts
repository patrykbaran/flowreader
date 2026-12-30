import type { Browser, Page } from '@playwright/test'
import { add, epub, expect, novel, openBook, state, test } from './helpers'

const DB = 'https://test-db.europe-west1.firebasedatabase.app'
// The service worker would stand between the page and the stand-in database, which shares its address.
test.use({ serviceWorkers: 'block' })
const local = (db: string) => {
  const to = (u: string | URL) => String(u).replace(db, location.origin + '/__db'), f = window.fetch.bind(window), E = window.EventSource
  window.fetch = (u, o) => f(typeof u === 'string' ? to(u) : u, o)
  const open: EventSource[] = []
  window.EventSource = class extends E { constructor(u: string | URL) { super(to(u)); open.push(this) } }
  // A lost connection, as the page sees it.
  Object.assign(window, { drop: () => open.splice(0).forEach((e) => { e.close(); e.dispatchEvent(new Event('error')) }) })
}
const drop = (p: Page) => p.evaluate(() => (window as any).drop())
test.beforeEach(({ page }) => page.addInitScript(local, DB))
const line = (tv: Page) => tv.evaluate(() => { const y = innerHeight * 0.3; for (const p of document.querySelectorAll('.bk p, .bk h1')) if (p.getBoundingClientRect().bottom > y + 3) return p.textContent!.slice(0, 40); return '' })
async function television(browser: Browser) {
  const c = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 2, isMobile: false, hasTouch: false, ignoreHTTPSErrors: true, proxy: { server: 'http://127.0.0.1:4199' } }), page = await c.newPage(), bad: string[] = []
  page.on('pageerror', (e) => bad.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') bad.push(m.text()) })
  await page.addInitScript(local, DB); await page.goto('https://tv.flowreader.test/')
  return { page, bad }
}
async function pair(phone: Page, tv: Page) {
  await expect(tv.locator('.code')).toHaveText(/^\d{4} \d{4}$/)
  const code = (await tv.locator('.code').textContent())!
  await phone.getByRole('button', { name: 'Ustawienia' }).click(); await phone.getByRole('button', { name: 'Telewizor' }).click()
  await phone.getByLabel('Adres bazy').fill(DB + '/'); await phone.getByLabel('Kod z telewizora').fill(code)
  await phone.getByRole('button', { name: 'Połącz', exact: true }).click()
  await expect(phone.getByText('Połączono z telewizorem')).toBeVisible({ timeout: 20_000 }); await expect(phone.getByRole('dialog')).toHaveCount(0)
  await phone.getByRole('button', { name: 'Biblioteka' }).click()
}
const remote = async (phone: Page) => { await phone.evaluate(() => (window.reader as any).set({ chrome: true })); await phone.getByRole('button', { name: 'Telewizor' }).click(); await expect(phone.getByRole('button', { name: 'Czytaj na telewizorze' })).toBeEnabled({ timeout: 20_000 }) }

test('television: pairing, the phone as a remote and one shared place', async ({ page, browser }) => {
  test.setTimeout(90_000)
  const t = await television(browser), tv = t.page
  await add(page, 'n.epub', novel(6, 24)); await pair(page, tv)
  await expect(tv.locator('.report')).toContainText('Wybierz książkę w telefonie')
  await openBook(page, 'Powieść')
  await page.evaluate(() => window.reader.go({ s: 2, o: 1530 }, false)); const from = (await state(page)).pos
  await remote(page)
  // The television opens at the very character the phone was at.
  const near = await page.evaluate(async (p) => (await window.reader.sectionText(p.s)).slice(p.o, p.o + 30), from)
  await expect.poll(() => tv.evaluate((n) => { const w = document.createTreeWalker(document.querySelector('.bk') ?? document.body, NodeFilter.SHOW_TEXT); for (let x = w.nextNode() as Text | null; x; x = w.nextNode() as Text | null) { const i = x.data.indexOf(n); if (i >= 0) { const r = document.createRange(); r.setStart(x, i); r.setEnd(x, i + 1); return Math.abs(r.getBoundingClientRect().top - innerHeight * 0.3) } } return 999 }, near)).toBeLessThan(45)
  const a = await line(tv)
  // A command given while the television has no connection is carried out when it is back.
  await drop(tv); await page.getByRole('button', { name: 'Czytaj na telewizorze' }).click(); await expect(tv.locator('.bar')).not.toHaveClass(/on/)
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Akapit dalej' }).click()
  await expect.poll(() => line(tv)).not.toBe(a); await page.waitForTimeout(600)
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Szybciej' }).last().click()
  await expect(tv.locator('.hud')).toHaveText('240 sł./min'); await expect(page.getByText('240 sł./min')).toBeVisible()
  // The television's own remote is seen on the phone.
  await tv.keyboard.press('Enter'); await expect(page.getByRole('button', { name: 'Czytaj na telewizorze' })).toBeVisible()
  await page.getByRole('radio', { name: 'RSVP' }).last().click(); await expect(tv.locator('.rsvp-word')).toBeVisible()
  await page.getByRole('radio', { name: 'Autoscroll' }).last().click(); await expect(tv.locator('.bk p').first()).toBeVisible(); await expect.poll(() => line(tv)).not.toBe('')
  await page.waitForTimeout(500)
  const there = await line(tv)
  await page.getByRole('button', { name: 'Czytaj na telefonie' }).click()
  await expect.poll(async () => { const p = (await state(page)).pos; return p.s * 1e6 + p.o }).toBeGreaterThan(from.s * 1e6 + from.o + 300)
  const p = (await state(page)).pos, text = await page.evaluate(async (p) => { const x = await window.reader.sectionText(p.s); return x.slice(Math.max(0, p.o - 900), p.o + 60) }, p)
  expect(text).toContain(there.slice(0, 30))
  // Nothing readable ever reaches the database, and the delivered book is gone from it.
  const dump = await (await page.request.get('https://flowreader.test/__db/__dump', { ignoreHTTPSErrors: true })).text()
  expect(dump).toContain('"tv"'); expect(dump).not.toMatch(/Powieść|Rozdział|ksi/); expect(dump).not.toContain('"s":{'); expect(t.bad).toEqual([])
})

test('television: reading on either side is found on the other after both were closed', async ({ page, browser }) => {
  test.setTimeout(90_000)
  const t = await television(browser), tv = t.page
  await add(page, 'n.epub', novel(6, 24)); await pair(page, tv); await openBook(page, 'Powieść'); await remote(page)
  await page.getByRole('button', { name: 'Zamknij' }).click(); await page.getByRole('button', { name: 'Wróć do biblioteki' }).click()
  // The phone is closed; the television reads on alone, also after a lost connection.
  await page.goto('about:blank'); await drop(tv)
  await tv.keyboard.press('Enter'); for (let i = 0; i < 8; i++) await tv.keyboard.press('ArrowRight')
  await tv.waitForTimeout(6500); await tv.keyboard.press('Enter'); await tv.waitForTimeout(800); const there = await line(tv)
  await page.goto('/'); await page.waitForTimeout(1500); await openBook(page, 'Powieść')
  const p = (await state(page)).pos; expect(p.s * 1e6 + p.o).toBeGreaterThan(1500)
  expect(await page.evaluate(async (p) => { const x = await window.reader.sectionText(p.s); return x.slice(Math.max(0, p.o - 900), p.o + 60) }, p)).toContain(there.slice(0, 30))
  // Time read on the television counts on the phone.
  await expect.poll(() => page.evaluate(() => new Promise<number>((ok) => { const r = indexedDB.open('flowreader'); r.onsuccess = () => { const q = r.result.transaction('sessions').objectStore('sessions').getAll(); q.onsuccess = () => { r.result.close(); ok(q.result.filter((s: any) => s.mode === 'auto' && s.active > 5000).length) } } }))).toBe(1)
  // The other way round: on the phone to chapter five, while the television is off.
  await tv.goto('about:blank')
  await page.evaluate(() => window.reader.go({ s: 4, o: 900 }, false)); await page.waitForTimeout(4500)
  await tv.goto('https://tv.flowreader.test/')
  const mine = await page.evaluate(async () => (await window.reader.sectionText(4)).slice(900, 925))
  await expect.poll(() => tv.evaluate((n) => { for (const p of document.querySelectorAll('.bk p')) if (p.textContent!.includes(n)) { const r = p.getBoundingClientRect(); return r.bottom > innerHeight * 0.3 && r.top < innerHeight * 0.4 } return false }, mine)).toBe(true)
  expect(t.bad.filter((x) => !/Failed to load|EventSource|network|access control/i.test(x))).toEqual([])
})

test('television: a wrong code, disconnecting and a new code', async ({ page, browser }) => {
  const t = await television(browser), tv = t.page
  await add(page, 'n.epub', novel(2, 6)); await expect(tv.locator('.code')).toBeVisible()
  await page.getByRole('button', { name: 'Ustawienia' }).click(); await page.getByRole('button', { name: 'Telewizor' }).click()
  await page.getByLabel('Adres bazy').fill('https://example.com'); await page.getByLabel('Kod z telewizora').fill('00000000'); await page.getByRole('button', { name: 'Połącz', exact: true }).click(); await expect(page.getByText('To nie jest adres bazy')).toBeVisible()
  await page.getByLabel('Adres bazy').fill(DB); await page.getByRole('button', { name: 'Połącz', exact: true }).click(); await expect(page.getByText('Żaden telewizor nie pokazuje tego kodu')).toBeVisible()
  await page.getByRole('button', { name: 'Zamknij' }).click(); await expect(page.getByRole('dialog')).toHaveCount(0)
  const old = await tv.locator('.code').textContent()
  await pair(page, tv); await page.getByRole('button', { name: 'Ustawienia' }).click(); await page.getByRole('button', { name: /^Telewizor/ }).click()
  await page.getByRole('button', { name: 'Rozłącz' }).click(); await page.getByRole('alertdialog').getByRole('button', { name: 'Rozłącz' }).click()
  await expect(page.getByLabel('Kod z telewizora')).toBeVisible(); await expect(tv.locator('.code')).toHaveText(/^\d{4} \d{4}$/); expect(await tv.locator('.code').textContent()).not.toBe(old); expect(t.bad).toEqual([])
})

test('television: pictures travel with the book; disconnecting on the television is told to the phone', async ({ page, browser }) => {
  const t = await television(browser), tv = t.page
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  await add(page, 'o.epub', epub({ title: 'Obrazkowa', chapters: [{ title: 'Jeden', body: '<p>Przed obrazkiem.</p><p><img src="a &amp; b.png" alt=""/></p><p>Za obrazkiem.</p>' }], extra: { 'OPS/a & b.png': new Uint8Array(png) }, manifest: '<item id="im" href="a%20&amp;%20b.png" media-type="image/png"/>' }))
  await pair(page, tv); await openBook(page, 'Obrazkowa'); await remote(page)
  await expect.poll(() => tv.evaluate(() => { const i = document.querySelector<HTMLImageElement>('.bk img'); return !!i && i.src.startsWith('blob:') && i.naturalWidth === 1 })).toBe(true)
  await tv.getByRole('button', { name: 'Telefon' }).click(); await tv.keyboard.press('ArrowRight'); await tv.keyboard.press('Enter')
  await expect(tv.locator('.code')).toBeVisible(); await expect(page.getByRole('status').filter({ hasText: 'został rozłączony' })).toBeVisible()
  expect(await tv.evaluate(() => document.querySelectorAll('.bk').length)).toBe(0); expect(t.bad).toEqual([])
})
