import { ImportError } from './errors'
import { extract } from './normalize'
import { tocFromHeadings, type ParsedBook } from './epub'

/** UTF-8/16 when valid, otherwise the more plausible of the two legacy Polish encodings. */
export function decodeText(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b)
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b) } catch { /* legacy file */ }
  const score = (s: string) => (s.match(/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ„”–—…]/g)?.length ?? 0) - 3 * (s.match(/[\u0080-\u009f¶Ľľ¦±ˇĽ]/g)?.length ?? 0)
  const [w, i] = ['windows-1250', 'iso-8859-2'].map((e) => new TextDecoder(e).decode(b))
  return score(i) > score(w) ? i : w
}

const HEAD = /^(rozdział|część|księga|tom|chapter|part|book|prolog|epilog|prologue|epilogue|wstęp|zakończenie|przedmowa)(?![\p{L}])[^.!?]{0,80}\.?$|^[IVXLC]{1,7}\.?$/iu

/** Splits into paragraphs; files hard-wrapped at a fixed column are joined back. */
export function paragraphs(text: string): string[] {
  const t = text.replace(/\r\n?/g, '\n').replace(/^\ufeff/, '').replace(/\0/g, '')
  const lines = t.split('\n')
  const filled = lines.filter((l) => l.trim())
  const avg = filled.reduce((a, l) => a + l.length, 0) / Math.max(1, filled.length)
  const blank = lines.length - filled.length
  const wrapped = blank > filled.length * 0.04 && avg < 100
  if (!wrapped) return filled.map((l) => l.trim())
  return t.split(/\n[ \t]*\n+/).map((p) => p.split('\n').map((l) => l.trim()).filter(Boolean).join(' ').replace(/(\p{Ll})- (\p{Ll})/gu, '$1$2')).filter(Boolean)
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
export function parseTxt(data: ArrayBuffer, name: string): ParsedBook {
  const ps = paragraphs(decodeText(new Uint8Array(data)))
  if (!ps.length) throw new ImportError('empty')
  const groups: string[][] = [[]]
  let len = 0
  for (const p of ps) {
    const h = p.length < 90 && HEAD.test(p)
    if (len && (h || len > 45_000)) { groups.push([]); len = 0 }
    groups[groups.length - 1].push(h ? `<h2>${esc(p)}</h2>` : `<p>${esc(p)}</p>`)
    len += p.length
  }
  const sections = groups.map((g) => { const d = document.createElement('div'); d.innerHTML = g.join('').normalize('NFC').replace(/[ \t]+/g, ' '); return extract(d) })
  const base = name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim()
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(base)
  return { title: m ? m[2] : base || 'Bez tytułu', author: m ? m[1] : '', language: /[ąęłśżź]/i.test(ps.slice(0, 50).join(' ')) ? 'pl' : '', sections, toc: tocFromHeadings(sections), resources: [], css: '', fonts: [], cover: null }
}
