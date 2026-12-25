// Checks a deployed copy: node tests/live.mjs https://user.github.io/flowreader/ book.epub
import { webkit } from '@playwright/test'
const [url, book] = process.argv.slice(2)
const b = await webkit.launch(), c = await b.newContext({ viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
const p = await c.newPage(), bad = []
p.on('pageerror', (e) => bad.push('error ' + e.message)); p.on('console', (m) => m.type() === 'error' && bad.push('console ' + m.text()))
p.on('request', (r) => { if (!r.url().startsWith(url) && !/^(blob|data):/.test(r.url())) bad.push('foreign request ' + r.url()) })
await p.goto(url); await p.evaluate(() => navigator.serviceWorker.ready.then(() => 1))
await p.locator('input[type=file][multiple]').first().setInputFiles(book); await p.locator('.tile').first().waitFor({ timeout: 30000 })
await p.reload(); await p.waitForFunction(() => !!navigator.serviceWorker.controller)
console.log('cached files', await p.evaluate(async () => (await (await caches.open((await caches.keys())[0])).keys()).length))
await c.setOffline(true).catch(() => {}); await p.reload().catch((e) => bad.push('offline reload ' + e.message.split('\n')[0]))
await p.locator('.tile').first().click(); await p.locator('.paged .bk').first().waitFor()
const text = await p.waitForFunction(() => [...document.querySelectorAll('.paged .bk')].map((e) => e.textContent.trim()).find((t) => t.length > 200)).then((h) => h.jsonValue())
console.log('offline text:', text.slice(0, 60).replace(/\s+/g, ' '))
const errors = [...bad] // the probe below fails on purpose
if (await p.evaluate(() => fetch('./not-cached-' + Date.now()).then(() => true, () => false))) errors.push('the network was still reachable')
console.log(errors.length ? errors.join('\n') : 'no errors, no foreign requests')
await b.close(); process.exit(errors.length ? 1 : 0)
