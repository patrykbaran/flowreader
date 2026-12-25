import type { BookFont } from '../core/types'
import { convertCss } from './css'
import { ImportError } from './errors'
import { extract, imageSize, sanitize, split, type Extracted } from './normalize'

export interface ParsedBook {
  title: string; author: string; series?: string; language: string; publisher?: string; year?: string; description?: string
  sections: Extracted[]
  toc: { title: string; s: number; o: number; depth: number }[]
  resources: { path: string; type: string; data: Uint8Array }[]
  css: string
  fonts: BookFont[]
  cover: { type: string; data: Uint8Array } | null
}

function unzip(data: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  return new Promise((ok, fail) => {
    const w = new Worker(new URL('./zip.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e) => { w.terminate(); if (e.data.error) fail(new ImportError(e.data.error)); else ok(new Map(e.data.entries)) }
    w.onerror = () => { w.terminate(); fail(new ImportError('corrupt')) }
    w.postMessage(data)
  })
}

/** Resolves href against the folder of base; the result can never leave the archive. */
export function resolvePath(base: string, href: string): string {
  try {
    const u = new URL(href, 'http://x/' + base.split('/').map(encodeURIComponent).join('/'))
    if (u.host !== 'x') return ''
    return decodeURIComponent(u.pathname.slice(1)) + (u.hash ? '#' + decodeURIComponent(u.hash.slice(1)) : '')
  } catch { return '' }
}

const FONT_OBFUSCATION = /^http:\/\/(www\.idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC)$/
const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml')
const all = (d: Document | Element, name: string) => [...d.getElementsByTagNameNS('*', name)]
const TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', avif: 'image/avif' }
const breathe = () => new Promise<void>((r) => setTimeout(r))

export async function parseEpub(data: ArrayBuffer, onProgress: (f: number) => void): Promise<ParsedBook> {
  const zip = await unzip(data)
  onProgress(0.15)
  const lower = new Map([...zip.keys()].map((k) => [k.toLowerCase(), k]))
  const get = (p: string) => zip.get(p) ?? zip.get(lower.get(p.toLowerCase()) ?? '')
  const dec = (p: string) => {
    const b = get(p)
    if (!b) return ''
    const enc = b[0] === 0xff && b[1] === 0xfe ? 'utf-16le' : b[0] === 0xfe && b[1] === 0xff ? 'utf-16be'
      : /encoding\s*=\s*["']([\w-]+)/i.exec(String.fromCharCode(...b.subarray(0, 100)))?.[1] ?? 'utf-8'
    try { return new TextDecoder(enc).decode(b) } catch { return new TextDecoder().decode(b) }
  }

  // DRM: any encryption other than font obfuscation, or a known rights file.
  const enc = dec('META-INF/encryption.xml')
  const obfuscated = new Set<string>()
  if (enc) {
    for (const d of all(xml(enc), 'EncryptedData')) {
      const alg = all(d, 'EncryptionMethod')[0]?.getAttribute('Algorithm') ?? ''
      if (!FONT_OBFUSCATION.test(alg)) throw new ImportError('drm')
      obfuscated.add(decodeURIComponent(all(d, 'CipherReference')[0]?.getAttribute('URI') ?? ''))
    }
  }
  if (get('META-INF/rights.xml') || get('META-INF/sinf.xml') || get('META-INF/license.lcpl')) throw new ImportError('drm')

  const opfPath = all(xml(dec('META-INF/container.xml')), 'rootfile')[0]?.getAttribute('full-path') ?? [...zip.keys()].find((k) => k.endsWith('.opf')) ?? ''
  const opf = xml(dec(opfPath))
  if (!opfPath || !all(opf, 'spine').length) throw new ImportError('corrupt')
  const meta = (n: string) => all(opf, n).map((e) => (e.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean)
  const metas = all(opf, 'meta')
  const named = (n: string) => metas.find((m) => m.getAttribute('name') === n)?.getAttribute('content') ?? undefined
  const prop = (n: string) => metas.find((m) => m.getAttribute('property') === n)?.textContent?.trim() || undefined

  const items = all(opf, 'item').map((e) => ({
    id: e.getAttribute('id') ?? '', path: resolvePath(opfPath, e.getAttribute('href') ?? '').split('#')[0],
    type: e.getAttribute('media-type') ?? '', props: e.getAttribute('properties') ?? '',
  }))
  const byId = new Map(items.map((i) => [i.id, i]))
  const spine = all(opf, 'itemref').map((e) => byId.get(e.getAttribute('idref') ?? '')).filter((i) => i && get(i.path) && !/^image\//.test(i.type)) as typeof items

  const resources = new Map<string, { path: string; type: string; data: Uint8Array }>()
  const sizes = new Map<string, { w: number; h: number } | null>()
  const useResource = (path: string, type?: string) => {
    if (resources.has(path)) return true
    const b = get(path)
    const t = type ?? TYPES[path.split('.').pop()?.toLowerCase() ?? '']
    if (!b || !t) return false
    resources.set(path, { path, type: t, data: b })
    return true
  }

  // Styles, in the order the documents reference them.
  const cssPaths = new Set<string>(), sectionsRaw: { path: string; ex: Extracted }[] = []
  let inlineCss = ''
  for (let i = 0; i < spine.length; i++) {
    const it = spine[i]
    const src = dec(it.path)
    for (const m of src.matchAll(/<link\b[^>]*>/gi)) {
      const h = /stylesheet/i.test(m[0]) && /href\s*=\s*["']([^"']+)/i.exec(m[0])?.[1]
      if (h) cssPaths.add(resolvePath(it.path, h.replace(/&amp;/g, '&')))
    }
    if (i < 4) for (const m of src.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) inlineCss += m[1].replace(/<!\[CDATA\[|\]\]>|<!--|-->/g, '') + '\n'
    const root = sanitize(src, {
      resolve: (h) => resolvePath(it.path, h),
      size: (p) => { if (!sizes.has(p)) { const b = get(p); sizes.set(p, b ? imageSize(b) : null) } return sizes.get(p)! },
    })
    root.querySelectorAll<HTMLElement>('img').forEach((im) => { if (!useResource(im.dataset.src ?? '')) im.remove() })
    for (const part of split(root)) {
      const ex = extract(part)
      if (ex.text.trim() || /<img/.test(ex.html)) sectionsRaw.push({ path: it.path, ex })
    }
    onProgress(0.15 + (0.6 * (i + 1)) / spine.length)
    await breathe()
  }
  if (!sectionsRaw.some((s) => s.ex.text.trim())) throw new ImportError('empty')

  // Links become shared positions, so nothing depends on element ids at reading time.
  const where = new Map<string, { s: number; o: number }>()
  sectionsRaw.forEach(({ path, ex }, s) => {
    if (!where.has(path)) where.set(path, { s, o: 0 })
    for (const [id, o] of ex.anchors) if (!where.has(path + '#' + id)) where.set(path + '#' + id, { s, o })
  })
  const locate = (h: string) => where.get(h) ?? where.get(h.split('#')[0])
  const unesc = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"')
  for (const { ex } of sectionsRaw) {
    ex.html = ex.html.replace(/ data-href="([^"]*)"/g, (_, h: string) => { const p = locate(unesc(h)); return p ? ` data-goto="${p.s}:${p.o}"` : '' })
  }

  let css = '', fonts: BookFont[] = []
  const addCss = (text: string, base: string) => { const r = convertCss(text, (u) => resolvePath(base, u)); css += r.css; fonts.push(...r.fonts) }
  for (const p of cssPaths) {
    const text = dec(p)
    for (const m of text.matchAll(/@import\s+(?:url\()?["']?([^"')\s;]+)/g)) { const q = resolvePath(p, m[1]); if (!cssPaths.has(q)) addCss(dec(q), q) }
    addCss(text, p)
  }
  addCss(inlineCss, opfPath)
  fonts = fonts.filter((f, i) => !obfuscated.has(f.path) && fonts.findIndex((g) => g.family === f.family && g.weight === f.weight && g.style === f.style) === i && useResource(f.path, 'font'))

  // Table of contents: EPUB 3 nav, then NCX, then headings.
  const toc: ParsedBook['toc'] = []
  const add = (title: string, href: string, base: string, depth: number) => {
    const p = locate(resolvePath(base, href)), t = title.replace(/\s+/g, ' ').trim()
    if (p && t) toc.push({ title: t.slice(0, 200), ...p, depth })
  }
  const nav = items.find((i) => /\bnav\b/.test(i.props))
  if (nav) {
    const src = dec(nav.path)
    let d = new DOMParser().parseFromString(src, 'application/xhtml+xml')
    if (d.querySelector('parsererror')) d = new DOMParser().parseFromString(src, 'text/html')
    const navs = [...d.querySelectorAll('nav')]
    const n = navs.find((x) => /\btoc\b/.test(x.getAttribute('epub:type') ?? x.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ?? '')) ?? navs[0]
    const walk = (ol: Element, depth: number) => {
      for (const li of ol.children) {
        const a = [...li.children].find((c) => c.localName === 'a' || c.localName === 'span')
        if (a?.localName === 'a') add(a.textContent ?? '', a.getAttribute('href') ?? '', nav.path, depth)
        const sub = [...li.children].find((c) => c.localName === 'ol')
        if (sub && depth < 4) walk(sub, depth + 1)
      }
    }
    const ol = n?.querySelector('ol')
    if (ol) walk(ol, 0)
  }
  if (!toc.length) {
    const ncx = byId.get(all(opf, 'spine')[0].getAttribute('toc') ?? '') ?? items.find((i) => i.type === 'application/x-dtbncx+xml')
    if (ncx) {
      const walk = (el: Element, depth: number) => {
        for (const np of [...el.children].filter((c) => c.localName === 'navPoint')) {
          add(all(np, 'text')[0]?.textContent ?? '', all(np, 'content')[0]?.getAttribute('src') ?? '', ncx.path, depth)
          if (depth < 4) walk(np, depth + 1)
        }
      }
      const map = all(xml(dec(ncx.path)), 'navMap')[0]
      if (map) walk(map, 0)
    }
  }
  if (!toc.length) toc.push(...tocFromHeadings(sectionsRaw.map((s) => s.ex)))
  toc.sort((a, b) => a.s - b.s || a.o - b.o)

  // Cover: declared image, then an item that looks like one, then the first image of the first pages.
  const isImg = (i?: (typeof items)[number]) => (i && /^image\//.test(i.type) && get(i.path) ? i : undefined)
  const coverItem = isImg(items.find((i) => /cover-image/.test(i.props))) ?? isImg(byId.get(named('cover') ?? '')) ?? isImg(items.find((i) => /cover/i.test(i.id + i.path) && /^image\//.test(i.type)))
  const firstImg = sectionsRaw.slice(0, 2).map((s) => /<img[^>]* data-src="([^"]+)"/.exec(s.ex.html)?.[1]).find(Boolean)
  const coverPath = coverItem?.path ?? (firstImg && unesc(firstImg))
  const cb = coverPath ? get(coverPath) : undefined

  const desc = meta('description')[0]
  onProgress(0.85)
  return {
    title: meta('title')[0] ?? 'Bez tytułu', author: [...new Set(meta('creator'))].join(', '), language: (meta('language')[0] ?? '').slice(0, 12),
    series: prop('belongs-to-collection') ?? named('calibre:series'), publisher: meta('publisher')[0], year: /\d{4}/.exec(meta('date')[0] ?? '')?.[0],
    description: desc && (new DOMParser().parseFromString(desc, 'text/html').body.textContent ?? '').trim().slice(0, 4000),
    sections: sectionsRaw.map((s) => s.ex), toc, resources: [...resources.values()], css, fonts,
    cover: cb ? { type: coverItem?.type ?? TYPES[coverPath!.split('.').pop()!.toLowerCase()] ?? 'image/jpeg', data: cb } : null,
  }
}

export function tocFromHeadings(sections: Extracted[]) {
  const out: ParsedBook['toc'] = []
  sections.forEach((x, s) => {
    for (let i = 0; i < x.blocks.length; i++) {
      if (x.kinds[i] !== 'h') continue
      const t = x.text.slice(x.blocks[i], x.blocks[i + 1] ?? x.blocks[i] + 200).trim()
      if (t) { out.push({ title: t.slice(0, 120), s, o: x.blocks[i], depth: 0 }); break }
    }
  })
  return out
}
