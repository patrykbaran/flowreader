import { expect, test as baseTest, type Page } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'
import type { ReaderController } from '../../src/reader/controller'

declare global { interface Window { reader: ReaderController & Record<string, any>; pwned?: unknown } }

/** Every test fails on an uncaught error, a console error or a request to another origin. */
export const test = baseTest.extend<{ guard: void }>({
  guard: [async ({ page }, use) => {
    const bad: string[] = []
    page.on('pageerror', (e) => bad.push('pageerror ' + e.message))
    page.on('console', (m) => { if (m.type() === 'error') bad.push('console ' + m.text()) })
    page.on('request', (r) => { if (/^https?:/.test(r.url()) && !r.url().startsWith('https://flowreader.test/')) bad.push('external ' + r.url()) })
    await use()
    expect(bad).toEqual([])
  }, { auto: true }],
})
export { expect }

const WORDS = 'książka wieczór okno światło cisza droga miasto rzeka dom ogród pamięć słowo głos ręka czas noc poranek ulica drzewo wiatr chłopiec dziewczyna nauczyciel zegar list podróż gwiazda morze śnieg żółty zielony powoli nagle zawsze nigdy jeszcze ponieważ chociaż'.split(' ')
/** Deterministic Polish-looking prose with dialog. */
export function prose(seed: number, paragraphs: number, wordsPer = 60) {
  let x = seed * 9301 + 49297
  const r = (n: number) => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x % n }
  return Array.from({ length: paragraphs }, (_, p) => {
    const w = Array.from({ length: p % 5 === 4 ? 9 : wordsPer - 20 + r(40) }, (_, i) => { const t = WORDS[r(WORDS.length)]; return (i % 11 === 0 ? t[0].toUpperCase() + t.slice(1) : t) + (i % 11 === 10 ? '.' : i % 11 === 5 ? ',' : '') })
    return (p % 5 === 4 ? '— ' : '') + w.join(' ') + '.'
  })
}
export interface Spec { title?: string; author?: string; chapters: { title: string; body: string }[]; css?: string; extra?: Record<string, Uint8Array | string>; manifest?: string }
export function epub(s: Spec): Buffer {
  const files: Record<string, Uint8Array> = {}
  const put = (n: string, d: string | Uint8Array) => { files[n] = typeof d === 'string' ? strToU8(d) : d }
  put('mimetype', 'application/epub+zip')
  put('META-INF/container.xml', '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  put('OPS/book.opf', `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">x</dc:identifier><dc:title>${s.title ?? 'Próba'}</dc:title><dc:creator>${s.author ?? 'Jan Test'}</dc:creator><dc:language>pl</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="s.css" media-type="text/css"/>${s.chapters.map((_, i) => `<item id="c${i}" href="c${i}.xhtml" media-type="application/xhtml+xml"/>`).join('')}${s.manifest ?? ''}</manifest><spine>${s.chapters.map((_, i) => `<itemref idref="c${i}"/>`).join('')}</spine></package>`)
  put('OPS/nav.xhtml', `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>${s.chapters.map((c, i) => `<li><a href="c${i}.xhtml">${c.title}</a></li>`).join('')}</ol></nav></body></html>`)
  put('OPS/s.css', s.css ?? 'p{margin:0;text-indent:1.2em} h1{page-break-before:always;text-align:center}')
  s.chapters.forEach((c, i) => put(`OPS/c${i}.xhtml`, `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>x</title><link rel="stylesheet" href="s.css"/></head><body><h1>${c.title}</h1>${c.body}</body></html>`))
  for (const [k, v] of Object.entries(s.extra ?? {})) put(k, v)
  return Buffer.from(zipSync(files))
}
export const novel = (chapters = 6, paras = 24, title = 'Powieść próbna') => epub({ title, chapters: Array.from({ length: chapters }, (_, i) => ({ title: `Rozdział ${i + 1}`, body: prose(i + 1, paras).map((p) => `<p>${p}</p>`).join('\n') })) })

export async function add(page: Page, name: string, buffer: Buffer, wait: string | RegExp = /Dodano/) {
  if (!page.url().startsWith('https')) await page.goto('/')
  await page.locator('input[type=file][multiple]').setInputFiles({ name, mimeType: name.endsWith('txt') ? 'text/plain' : 'application/epub+zip', buffer })
  await expect(page.getByText(wait).first()).toBeVisible({ timeout: 20_000 })
}
export async function openBook(page: Page, title: string) {
  await page.getByRole('button', { name: new RegExp(title) }).last().click()
  await ready(page)
}
export async function ready(page: Page) { await page.waitForFunction(() => window.reader?.get().ready); await page.waitForTimeout(250) }
export const state = (page: Page) => page.evaluate(() => { const s = window.reader.get(); return { pos: s.pos, mode: s.mode, playing: s.playing, page: s.page, settings: s.settings, profile: s.profile.name, dirty: s.dirty, frac: s.frac, chrome: s.chrome, ended: s.ended } })
/** Where the shared position is drawn right now, in screen px. */
export const drawn = (page: Page) => page.evaluate(() => { const r = window.reader, p = r.get().pos; for (const d of r.content.live) if (d.i === p.s) { const q = d.rectOf(p.o); return { x: q.left, y: q.top, W: innerWidth, H: innerHeight, anchor: r.view.anchor as number } } return null })
export const mid = async (page: Page) => { const v = page.viewportSize()!; await page.mouse.click(v.width / 2, v.height * 0.4) }
