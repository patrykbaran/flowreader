import type { Page } from '@playwright/test'
import { add, epub, expect, openBook, state, test } from './helpers'

declare global { interface Window { asked: { url: string; body: any }[]; how: string } }

const LINE = 0.67
const words = 'she broke the ice and then he went on about nothing in particular while rain fell over the harbour town'.split(' ')
const para = (seed: number, n: number) => { let x = seed * 7919 + 13; return Array.from({ length: n }, () => words[(x = (x * 1103515245 + 12345) & 0x7fffffff) % words.length]).join(' ') + '.' }
const chapters = (n: number, paras: number) => Array.from({ length: n }, (_, c) => ({ title: `Chapter ${c + 1}`, body: Array.from({ length: paras }, (_, p) => `<p>${para(c * 100 + p, 20 + ((c + p * 7) % 60))}</p>`).join('') }))
const book = (n = 5, paras = 24) => epub({ title: 'English Novel', chapters: chapters(n, paras) })

// Google is never called from tests: a stand-in returns the same words with Polish endings, a little longer than the original.
async function google(page: Page, key: string | null = 'test-key') {
  await page.addInitScript((k) => {
    if (k && !sessionStorage.getItem('seeded')) { localStorage.setItem('lektor-klucz', k); sessionStorage.setItem('seeded', '1') }
    window.asked = []; window.how = ''
    const wav = () => { const h = new DataView(new ArrayBuffer(44 + 24000)), tag = (o: number, s: string) => [...s].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)))
      tag(0, 'RIFF'); h.setUint32(4, 36 + 24000, true); tag(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true); h.setUint32(24, 24000, true); h.setUint32(28, 48000, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); tag(36, 'data'); h.setUint32(40, 24000, true)
      for (let i = 0; i < 12000; i++) h.setInt16(44 + 2 * i, 3000 * Math.sin(i / 9), true)
      return btoa(Array.from(new Uint8Array(h.buffer), (b) => String.fromCharCode(b)).join('')) }
    window.fetch = async (url, init) => {
      const body = JSON.parse(init!.body as string)
      window.asked.push({ url: String(url), body })
      await new Promise((r) => setTimeout(r, 60))
      if (window.how === 'offline') throw new TypeError('Load failed')
      if (String(url).includes('texttospeech')) return Response.json({ audioContent: wav() })
      if (window.how === 'blocked') return Response.json({ error: { message: 'blocked', details: [{ reason: 'API_KEY_SERVICE_BLOCKED' }] } }, { status: 403 })
      return Response.json({ data: { translations: body.q.map((t: string) => ({ translatedText: t.replace(/\p{L}+/gu, (w) => w + 'ął') })) } })
    }
  }, key)
}
const button = (page: Page) => page.getByRole('button', { name: 'Tłumaczenie na polski' })
const on = async (page: Page) => { await page.evaluate(() => window.reader.setTranslate(true)); await translated(page) }
/** What is really visible at the middle of the text column, row by row: Polish above the line and the original below it. */
const rows = (page: Page) => page.evaluate((LINE) => {
  const H = innerHeight, y = H * LINE, bad: string[] = [], spans = [...document.querySelectorAll<HTMLElement>('.tr')]
  let above = 0, below = 0
  for (const p of document.querySelectorAll<HTMLElement>('.bk p, .bk h1')) {
    const r = p.getBoundingClientRect(), s = p.querySelector<HTMLElement>('.tr')
    if (r.bottom < 0 || r.top > H) continue
    if (r.bottom < y) { above++; if (!s || getComputedStyle(s).visibility === 'hidden' || !['none', ''].includes(getComputedStyle(s).clipPath)) bad.push('above ' + p.textContent!.slice(0, 20)) }
    else if (r.top > y) { below++; if (s && getComputedStyle(s).visibility !== 'hidden') bad.push('below ' + p.textContent!.slice(0, 20)) }
    else if (s) { const cut = s.getBoundingClientRect().bottom - Number(/inset\(0(?:px)? 0(?:px)? ([\d.]+)px/.exec(s.style.clipPath)?.[1] ?? NaN); if (!(Math.abs(cut - y) < 1)) bad.push('cut ' + cut) } else bad.push('no span on the line')
    if (s && s.offsetHeight > p.offsetHeight + 1) bad.push('overflow')
  }
  return { bad, above, below, spans: spans.length }
}, LINE)
const translated = (page: Page) => expect.poll(async () => { const r = await rows(page); return r.spans > 0 ? r.bad : ['none yet'] }, { timeout: 9000 }).toEqual([])
const asked = (page: Page) => page.evaluate(() => window.asked)
const place = async (page: Page) => { const { s, o } = (await state(page)).pos; return s * 1e6 + o }

test('translation: Polish above the line, the original below, the place in the book untouched', async ({ page }) => {
  await google(page, null); await add(page, 'e.epub', book()); await openBook(page, 'English Novel')
  await page.evaluate(() => window.reader.go({ s: 2, o: 1500 }, false)); await page.mouse.click(200, 350)
  const p = (await state(page)).pos
  await button(page).click(); await page.getByLabel('Klucz Google').fill(' abc '); expect(await asked(page)).toEqual([])
  await page.getByRole('button', { name: 'Zapisz klucz' }).click(); await translated(page)
  expect((await state(page)).pos).toEqual(p); await expect(page.locator('.rule')).toBeVisible()
  const a = await asked(page)
  expect(a.every((x) => x.url === 'https://translation.googleapis.com/language/translate/v2' && x.body.target === 'pl')).toBe(true)
  // A few paragraphs ahead, not the whole chapter.
  expect(a.flatMap((x) => x.body.q).join('').length).toBeLessThan(5000)
  // Scrolling by hand keeps the line in place and asks for more.
  for (let i = 0; i < 6; i++) { await page.evaluate(() => { window.reader.view.intent = true; window.reader.view.el.scrollBy(0, 330) }); await page.waitForTimeout(260); if (i % 2) await translated(page) }
  const later = await place(page); expect(later).toBeGreaterThan(p.s * 1e6 + p.o)
  // Kept on the phone: opening the book again needs nothing from Google.
  await page.waitForTimeout(500); await page.reload(); await openBook(page, 'English Novel'); await translated(page)
  expect(await asked(page)).toEqual([]); expect(await place(page)).toBe(later)
  // Even when the page itself is shifted, languages change exactly at the line.
  expect(await page.evaluate(() => { const h = document.querySelector<HTMLElement>('.host')!; h.style.transform = 'translateY(-62px)'; window.reader.view.el.scrollTop += 5
    return new Promise<number>((ok) => setTimeout(() => { const s = [...document.querySelectorAll<HTMLElement>('.tr')].find((x) => x.style.clipPath)!, l = document.querySelector('.rule')!.getBoundingClientRect()
      const d = s ? Math.abs(s.getBoundingClientRect().bottom - Number(/inset\(0(?:px)? 0(?:px)? ([\d.]+)px/.exec(s.style.clipPath)![1]) - (l.top + l.bottom) / 2) : 0; h.style.transform = ''; window.reader.view.el.scrollTop -= 5; ok(d) }, 200)) })).toBeLessThan(1)
  // Changing the type measures everything again.
  await page.evaluate(() => window.reader.update({ size: 27, para: 1.2 })); await page.waitForTimeout(400); await translated(page); expect(await place(page)).toBe(later)
  await page.evaluate(() => window.reader.setTranslate(false)); await page.waitForTimeout(400)
  expect(await page.evaluate(() => ({ tr: document.querySelectorAll('.tr,.trb,.rule').length, paged: !!document.querySelector('.paged') }))).toEqual({ tr: 0, paged: true }); expect(await place(page)).toBe(later)
})

test('translation: autoscroll stays perfectly smooth while translations arrive', async ({ page }) => {
  await google(page); await add(page, 'e.epub', book(40, 3)); await openBook(page, 'English Novel'); await on(page)
  await page.evaluate(async () => { window.reader.update({ autoWpm: 700, size: 24 }); await window.reader.setMode('auto') })
  await page.evaluate(() => window.reader.play()); await page.waitForTimeout(1500)
  const r = await page.evaluate(async (LINE) => {
    const v = window.reader.view, steps: { dy: number; dt: number }[] = []; let off = 0, checks = 0, last = 0, english = 0
    const pick = () => [...document.querySelectorAll<HTMLElement>('.bk p')].find((p) => { const q = p.getBoundingClientRect(); return q.top > 0 && q.bottom > innerHeight * 0.3 }) ?? v.items.at(-1).el
    let ref: HTMLElement = pick(), y = ref.getBoundingClientRect().top
    await new Promise<void>((done) => {
      const t0 = performance.now()
      const f = (t: number) => {
        const n = ref.isConnected ? ref.getBoundingClientRect().top : NaN
        if (last && !Number.isNaN(n)) steps.push({ dy: y - n, dt: t - last })
        // The edge of the translation has to sit on the line in every frame.
        for (const s of document.querySelectorAll<HTMLElement>('.tr')) { const m = /inset\(0(?:px)? 0(?:px)? ([\d.]+)px/.exec(s.style.clipPath); if (m) { checks++; off = Math.max(off, Math.abs(s.getBoundingClientRect().bottom - Number(m[1]) - innerHeight * LINE)) } }
        for (const p of document.querySelectorAll<HTMLElement>('.bk p')) { const q = p.getBoundingClientRect(); if (q.bottom > 0 && q.top < innerHeight * LINE && !p.querySelector('.tr')) english++ }
        ref = pick(); y = ref.getBoundingClientRect().top; last = t
        if (t - t0 < 10_000) requestAnimationFrame(f); else done()
      }
      requestAnimationFrame(f)
    })
    return { steps, off, checks, english, speed: window.reader.auto!.speed }
  }, LINE)
  const err = r.steps.slice(2).map((s, i) => Math.abs(s.dy - (r.speed * r.steps[i + 2].dt) / 1000)).sort((a, b) => a - b), dt = r.steps.map((s) => s.dt).sort((a, b) => a - b)
  console.log(`translated autoscroll: ${r.steps.length} frames, ${r.speed.toFixed(1)} px/s, frame p95 ${dt[Math.floor(dt.length * 0.95)]} max ${dt.at(-1)} ms, step error p95 ${err[Math.floor(err.length * 0.95)].toFixed(3)} max ${err.at(-1)!.toFixed(3)} px, line off by ${r.off.toFixed(2)} px in ${r.checks} frames, untranslated above the line ${r.english}`)
  expect(err[Math.floor(err.length * 0.95)]).toBeLessThan(0.4); expect(err.at(-1)!).toBeLessThan(2.5)
  expect(dt[Math.floor(dt.length * 0.95)]).toBeLessThan(22); expect(r.checks).toBeGreaterThan(100); expect(r.off).toBeLessThan(1); expect(r.english).toBe(0)
})

test('translation: RSVP and the narrator go on in Polish from the same place', async ({ page }) => {
  await google(page); await add(page, 'e.epub', book()); await openBook(page, 'English Novel'); await on(page)
  await page.evaluate(() => window.reader.go({ s: 1, o: 2000 }, false)); const p = await place(page)
  for (let i = 0; i < 3; i++) for (const m of ['rsvp', 'auto', 'voice', 'classic']) { await page.evaluate((x) => window.reader.setMode(x as never), m); await page.waitForTimeout(150); expect((await state(page)).pos.s).toBe(1); expect(Math.abs((await place(page)) - p)).toBeLessThan(m === 'voice' ? 260 : 300) }
  await page.evaluate(() => window.reader.setMode('rsvp')); expect(await page.evaluate(() => window.reader.rsvp!.tokens[0].t)).toMatch(/ął/)
  const q = await place(page); await page.evaluate(() => { window.reader.update({ rsvpWpm: 900 }); window.reader.play() }); await page.waitForTimeout(2500); await page.evaluate(() => window.reader.halt())
  expect(await place(page)).toBeGreaterThan(q + 40); expect((await state(page)).pos.s).toBe(1)
  await page.evaluate(() => window.reader.setMode('voice')); await translated(page); await page.getByRole('button', { name: 'Słuchaj' }).click()
  await expect.poll(() => page.evaluate(() => window.asked.filter((x) => x.url.includes('texttospeech')).length)).toBeGreaterThan(1); await page.waitForTimeout(1500)
  const said = () => page.evaluate((LINE) => {
    const h = [...CSS.highlights.get('fr-say')!][0] as StaticRange, r = document.createRange(); r.setStart(h.startContainer, h.startOffset); r.setEnd(h.endContainer, h.endOffset)
    const say = window.asked.find((x) => x.url.includes('texttospeech'))!.body
    return { inPolish: !!h.startContainer.parentElement!.closest('.tr'), text: r.toString(), bottom: r.getBoundingClientRect().bottom, line: innerHeight * LINE, voice: say.voice.languageCode, said: say.input.text }
  }, LINE)
  const v = await said()
  expect(v.voice).toBe('pl-PL'); expect(v.said).toMatch(/ął/); expect(v.inPolish).toBe(true); expect(v.text).toMatch(/ął/)
  // Each new sentence slides into place for a moment, so a single measurement may fall into the slide.
  await expect.poll(async () => { const x = await said(); return x.bottom < x.line }, { intervals: [50] }).toBe(true)
})

test('translation: lost connection shows the original and recovers, a blocked key explains itself', async ({ page }) => {
  await google(page); await add(page, 'e.epub', book()); await openBook(page, 'English Novel')
  await page.evaluate(() => { window.how = 'offline' }); await page.evaluate(() => window.reader.setTranslate(true))
  await expect(page.getByText('Na razie widać oryginał')).toBeVisible(); expect(await page.locator('.tr').count()).toBe(0)
  await page.evaluate(() => { window.how = '' }); await translated(page)
  await page.evaluate(() => { window.how = 'blocked' }); await page.evaluate(() => window.reader.go({ s: 3, o: 900 }, false))
  await expect(page.getByText('Klucz nie ma dostępu do Cloud Translation API')).toBeVisible()
  const n = (await asked(page)).length; await page.waitForTimeout(1500); expect((await asked(page)).length).toBe(n)
  // Fixed in Google Cloud: switching it off and on tries again.
  await page.evaluate(async () => { window.how = ''; await window.reader.setTranslate(false); await window.reader.setTranslate(true) }); await translated(page)
})

test('translation: verse, lists, tables, loose text, pictures and footnotes', async ({ page }) => {
  await google(page)
  const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0))
  const body = `<p>roses are red<br/>violets are blue</p><div>loose words<p>inside there is a paragraph</p>and loose words after</div><ul><li>first thing</li><li><p>second thing</p><p>and more of it</p></li></ul><table><tr><td>cell one</td><td>cell two</td></tr></table><p><img src="x.png" alt=""/> beside a picture</p><p style="padding-left:30px">quoth the note<a epub:type="noteref" href="#n1"><sup>1</sup></a> again</p><p>* * *</p><p id="n1">the footnote itself</p>`
  await add(page, 'm.epub', epub({ title: 'Mixed English', chapters: [{ title: 'Things', body }, { title: 'More', body: `<p>${para(1, 60)}</p>`.repeat(9) }], extra: { 'OPS/x.png': png }, manifest: '<item id="x" href="x.png" media-type="image/png"/>' }))
  await openBook(page, 'Mixed English'); await page.evaluate(() => window.reader.setTranslate(true)); await expect(page.locator('.tr').nth(8)).toBeAttached()
  const got = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.bk')][0].querySelectorAll<HTMLElement>('.tr').values().map((s) => s.innerText.trim() || s.textContent!.trim()).toArray())
  expect(got).toEqual(['Thingsął', 'rosesął areął redął\nvioletsął areął blueął', 'looseął wordsął', 'insideął thereął isął aął paragraphął', 'andął looseął wordsął afterął', 'firstął thingął', 'secondął thingął', 'andął moreął ofął itął', 'cellął oneął', 'cellął twoął', 'quothął theął noteął againął 1', 'theął footnoteął itselfął'])
  expect(await page.evaluate(() => { const s = [...document.querySelectorAll<HTMLElement>('.tr')].find((x) => x.textContent!.startsWith('quoth'))!; return parseFloat(getComputedStyle(s).paddingLeft) })).toBeGreaterThanOrEqual(30)
  await page.locator('.tr a[data-goto]').click(); await expect(page.getByRole('dialog')).toContainText('the footnote itself')
})

test('translation: a paragraph selected in Polish can be highlighted, and it stays marked in both languages', async ({ page }) => {
  await google(page); await add(page, 'e.epub', book()); await openBook(page, 'English Novel'); await page.evaluate(() => window.reader.go({ s: 1, o: 900 }, false)); await on(page)
  const text = await page.evaluate(() => { const t = [...document.querySelectorAll<HTMLElement>('.tr')].find((x) => x.getBoundingClientRect().top > 60)!.firstChild as Text; getSelection()!.setBaseAndExtent(t, 4, t, 20); return t.data })
  await expect.poll(() => page.evaluate(() => window.reader.get().selection?.text)).toBe(text.slice(4, 20).trim())
  const a = (await page.evaluate(() => window.reader.get().selection))!
  await page.evaluate((a) => window.reader.putAnnotation({ id: 'h', bookId: window.reader.book.id, type: 'highlight', s: a.s, o: a.o, end: a.end, text: 'x', note: '', createdAt: 1 }), a)
  const marked = () => page.evaluate(() => [...CSS.highlights.get('fr-hl')!].map((h) => { const r = document.createRange(); r.setStart(h.startContainer, h.startOffset); r.setEnd(h.endContainer, h.endOffset); return r.toString() }))
  await expect.poll(async () => (await marked()).length).toBe(2)
  const [en, pl] = await marked(); expect(pl).toBe(text); expect(en.replace(/\p{L}+/gu, (w) => w + 'ął')).toBe(pl)
  await page.evaluate(() => window.reader.setTranslate(false)); await page.evaluate(() => window.reader.setTranslate(true)); await translated(page)
  await expect.poll(async () => (await marked()).length).toBe(2)
})

test('translation: the text after a cover picture is fetched without a gesture', async ({ page }) => {
  await google(page)
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  await add(page, 'c.epub', epub({
    title: 'English Novel', chapters: [{ title: '', body: '<p><img src="c.png" alt="" style="width:100%;height:500px"/></p>' }, ...chapters(2, 24)],
    extra: { 'OPS/c.png': png }, manifest: '<item id="png" href="c.png" media-type="image/png"/>',
  })); await openBook(page, 'English Novel')
  await page.evaluate(() => window.reader.setTranslate(true))
  const start = chapters(1, 1)[0].body.slice(3, 40)
  await expect.poll(async () => (await asked(page)).some((x) => x.body.q.some((q: string) => q.startsWith(start))), { timeout: 6000 }).toBe(true)
  await expect(page.locator('.tr').first()).toBeVisible()
})
