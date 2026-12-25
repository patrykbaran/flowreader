import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { zipSync } from 'fflate'
// @ts-expect-error plain JS helper
import { startProxy } from '../proxy.mjs'
import { add, epub, expect, novel, openBook, prose, state, test } from './helpers'

test('hostile EPUB content is neutralized', async ({ page }) => {
  const evil = `<script>window.pwned=1</script><p onclick="window.pwned=2" style="position:fixed;background:url(https://evil.example/a.png);color:red">Tekst</p><img src="x.png" onerror="window.pwned=3"/><img src="https://evil.example/t.png"/>
    <iframe src="https://evil.example"></iframe><a href="javascript:window.pwned=4">klik</a><svg xmlns="http://www.w3.org/2000/svg" onload="window.pwned=5"><script>window.pwned=6</script></svg><form action="https://evil.example"><input name="a"/></form><object data="x.swf"></object><style>@import url(https://evil.example/x.css);</style>`
  await add(page, 'e.epub', epub({ title: 'Złośliwa', css: '@import url(https://evil.example/i.css); body{background:url(https://evil.example/b.png)} p{position:fixed;top:0;background-image:url("https://evil.example/c.png")} .app{display:none} nav{display:none}', chapters: [{ title: 'Jeden', body: evil + prose(1, 5).map((p) => `<p>${p}</p>`).join('') }] }))
  await openBook(page, 'Złośliwa'); await page.waitForTimeout(500)
  const r = await page.evaluate(() => ({ pwned: window.pwned, html: document.querySelector('.bk')!.innerHTML, pos: getComputedStyle(document.querySelector('.bk p')!).position }))
  expect(r.pwned).toBeUndefined(); expect(r.pos).toBe('static')
  expect(r.html).not.toMatch(/script|onerror|onclick|onload|iframe|evil|javascript|<form|<input|<object|<svg/i)
  await page.goBack(); await expect(page.locator('nav.tabs')).toBeVisible()
})

test('clear errors for DRM, damaged, unsafe and unsupported files; duplicates are detected', async ({ page }) => {
  const drm = epub({ chapters: [{ title: 'A', body: '<p>x</p>' }], extra: { 'META-INF/encryption.xml': '<encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><EncryptedData xmlns="http://www.w3.org/2001/04/xmlenc#"><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/><CipherData><CipherReference URI="OPS/c0.xhtml"/></CipherData></EncryptedData></encryption>' } })
  const bomb = Buffer.from(zipSync({ 'a.txt': new Uint8Array(60 << 20) }))
  const good = novel(1, 3)
  const cases: [string, Buffer, RegExp][] = [['drm.epub', drm, /DRM/], ['bad.epub', good.subarray(0, 900), /uszkodzony/], ['bomb.epub', bomb, /bezpieczeństwa/], ['a.pdf', Buffer.from('%PDF-1.7'), /PDF nie jest/], ['a.bin', Buffer.from('abc'), /nie jest obsługiwany/]]
  await page.goto('/')
  for (const [n, b, re] of cases) { await add(page, n, b, re); await page.getByRole('alertdialog').getByRole('button', { name: 'OK' }).click() }
  await add(page, 'n.epub', good); await add(page, 'inna nazwa.epub', good, /jest już w bibliotece/)
  expect(await page.locator('.tile').count()).toBe(1)
})

test('TXT in windows-1250 with chapters', async ({ page }) => {
  const enc: Record<string, number> = { ą: 0xb9, ć: 0xe6, ę: 0xea, ł: 0xb3, ń: 0xf1, ó: 0xf3, ś: 0x9c, ź: 0x9f, ż: 0xbf, '—': 0x97 }
  const text = `Rozdział 1\n\n${prose(1, 5).join('\n\n')}\n\nRozdział 2\n\n${prose(2, 5).join('\n\n')}`
  await add(page, 'Prus - Kamizelka.txt', Buffer.from([...text].map((c) => enc[c] ?? c.charCodeAt(0))))
  await openBook(page, 'Kamizelka')
  expect(await page.evaluate(async () => [window.reader.book.author, window.reader.book.toc.map((t) => t.title), (await window.reader.sectionText(0)).includes('książka')])).toEqual(['Prus', ['Rozdział 1', 'Rozdział 2'], true])
})

test('works fully offline after the first visit', async ({ browser }) => {
  // A private server that is really shut down, so nothing can sneak through the network.
  const types: Record<string, string> = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', woff2: 'font/woff2', webmanifest: 'application/manifest+json' }
  const server = createServer((q, r) => { const f = q.url === '/' ? 'index.html' : q.url!.slice(1).split('?')[0]; try { const b = readFileSync('dist/' + f); r.setHeader('content-type', types[f.split('.').pop()!] ?? 'application/octet-stream'); r.end(b) } catch { r.statusCode = 404; r.end() } })
  await new Promise<void>((ok) => server.listen(0, () => ok()))
  const proxy = await startProxy({ target: (server.address() as { port: number }).port })
  const ctx = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: 'https://flowreader.test', proxy: { server: `http://127.0.0.1:${proxy.port}` }, viewport: { width: 402, height: 874 } })
  const page = await ctx.newPage(); await page.goto('/')
  await add(page, 'n.epub', novel(2, 8))
  await page.evaluate(() => navigator.serviceWorker.ready); await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  server.closeAllConnections(); await new Promise((ok) => server.close(ok))
  await page.close(); const again = await ctx.newPage()
  await again.goto('/'); await openBook(again, 'Powieść'); expect((await state(again)).pos).toEqual({ s: 0, o: 0 })
  await again.evaluate(() => window.reader.update({ font: 'literata' })); await again.waitForTimeout(300)
  expect(await again.evaluate(() => document.fonts.check('16px "Literata Variable"', 'ą'))).toBe(true)
  await again.goBack(); await add(again, 'm.epub', novel(1, 3, 'Druga'))
  await ctx.close(); proxy.close()
})

test('backup restores books, position, notes, profiles and statistics', async ({ page, context, browser }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'canShare', { value: undefined }) })
  await add(page, 'n.epub', novel(3, 10)); await openBook(page, 'Powieść')
  await page.evaluate(async () => {
    const r = window.reader; await r.go({ s: 1, o: 900 }); await r.toggleBookmark()
    await r.putAnnotation({ id: 'h1', bookId: r.book.id, type: 'highlight', s: 1, o: 910, end: 930, text: 'fragment', note: 'uwaga', createdAt: 1 }); r.update({ size: 27, rsvpWpm: 900, rsvpAdaptive: false }); await r.overwriteProfile(); await r.setMode('rsvp'); r.play()
  })
  await page.waitForTimeout(7000); await page.evaluate(() => window.reader.halt()); const pos = (await state(page)).pos
  await page.goBack(); await page.getByRole('button', { name: 'Ustawienia' }).click(); await page.getByRole('button', { name: /Kopia zapasowa/ }).click(); await page.getByRole('button', { name: 'Utwórz kopię zapasową' }).click()
  const dl = page.waitForEvent('download'); await page.getByRole('button', { name: /Zapisz kopię/ }).click(); const file = await (await dl).path()
  void context
  const other = await browser.newContext({ ignoreHTTPSErrors: true, baseURL: 'https://flowreader.test', viewport: { width: 402, height: 874 } }); const p2 = await other.newPage(); await p2.goto('/')
  await p2.getByRole('button', { name: 'Ustawienia' }).click(); await p2.getByRole('button', { name: /Kopia zapasowa/ }).click()
  await p2.getByLabel('Plik kopii zapasowej').setInputFiles({ name: 'k.zip', mimeType: 'application/zip', buffer: readFileSync(file) }); await p2.getByRole('button', { name: 'Przywróć', exact: true }).click(); await expect(p2.getByText(/Przywrócono: 1 książka/)).toBeVisible()
  // Restoring twice changes nothing.
  await p2.getByLabel('Plik kopii zapasowej').setInputFiles({ name: 'k.zip', mimeType: 'application/zip', buffer: readFileSync(file) }); await p2.getByRole('button', { name: 'Przywróć', exact: true }).click(); await expect(p2.getByText(/jest już w aplikacji/)).toBeVisible()
  await p2.getByRole('button', { name: 'Zamknij' }).click(); await p2.waitForTimeout(350)
  await p2.getByRole('button', { name: 'Aktywność' }).click(); await expect(p2.getByText('Słowa w RSVP')).toBeVisible(); await expect(p2.locator('.row', { hasText: 'Słowa w RSVP' }).locator('.row-v')).not.toHaveText('0')
  await p2.getByRole('button', { name: 'Biblioteka' }).click(); await openBook(p2, 'Powieść')
  expect((await state(p2)).pos).toEqual(pos); expect(await p2.evaluate(() => window.reader.get().annotations.map((a) => [a.type, a.note]))).toEqual([['bookmark', ''], ['highlight', 'uwaga']])
  await other.close()
})
