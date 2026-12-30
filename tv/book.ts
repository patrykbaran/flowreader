import type { Book, StoredSection } from '../src/core/types'
import type { Content } from '../src/reader/content'
import raw from './text.json'

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;')
const words = (t: string) => t.split(/\s+/).filter(Boolean).length

/** The built-in text in the shape the reader's engine expects, cut in three so that chapter seams are tried as well. */
const size = Math.ceil(raw.text.length / 3)
const sections: StoredSection[] = [0, 1, 2].map((i) => {
  const paras = raw.text.slice(i * size, (i + 1) * size), blocks: number[] = []
  let text = '', html = '', kinds = ''
  // Nothing between paragraphs: a line break there would count as the end of the previous one.
  const add = (t: string, tag: 'h1' | 'p') => { blocks.push(text.length); kinds += tag === 'p' ? 'p' : 'h'; text += t; html += `<${tag}>${esc(t)}</${tag}>` }
  if (!i) add(raw.title, 'h1')
  for (const p of paras) add(p, 'p')
  return { bookId: 'tv', i, html, text, blocks, kinds, skips: [] }
})
const chars = sections.reduce((n, s) => n + s.text.length, 0)
const total = sections.reduce((n, s) => n + words(s.text), 0)
const book = { id: 'tv', title: raw.title, toc: [], css: '', language: raw.lang, sections: sections.map((s) => ({ chars: s.text.length, words: words(s.text), start: 0, startWords: 0 })), chars, words: total } as unknown as Book
/** Stands in for a book sent from the phone. */
export const sample = { book, live: new Set(), onLive() {}, section: async (i: number) => sections[i], acquire: async () => '', release() {}, destroy() {} } as unknown as Content
