import { changed, db, isQuota, uid } from '../core/db'
import type { Book, Cover, SectionMeta } from '../core/types'
import { ImportError } from './errors'
import { parseEpub } from './epub'
import { countWords } from './normalize'
import { parseTxt } from './txt'

export const ENGINE = 1

export async function sha256(b: ArrayBuffer) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map((x) => x.toString(16).padStart(2, '0')).join('')
}

/** Shrinks cover art so that the library grid stays light. */
export async function makeCover(bookId: string, type: string, data: Uint8Array | Blob): Promise<Cover | null> {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data as BlobPart], { type }))
  try {
    const im = new Image()
    im.src = url
    await im.decode()
    const w0 = im.naturalWidth || 600, h0 = im.naturalHeight || 900
    const k = Math.min(1, 640 / w0, 1000 / h0)
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(w0 * k)); c.height = Math.max(1, Math.round(h0 * k))
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
    g.drawImage(im, 0, 0, c.width, c.height)
    const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.86))
    c.width = c.height = 0
    return b && { bookId, type: b.type, data: await b.arrayBuffer() }
  } catch { return null } finally { URL.revokeObjectURL(url) }
}

export type ImportResult = { book: Book; duplicate: boolean }
export async function importFile(file: File, onProgress: (f: number) => void = () => {}, preset?: Partial<Book>): Promise<ImportResult> {
  const data = await file.arrayBuffer()
  const head = new Uint8Array(data, 0, Math.min(4, data.byteLength))
  const zip = head[0] === 0x50 && head[1] === 0x4b
  if (String.fromCharCode(...head) === '%PDF') throw new ImportError('pdf')
  if (!zip && !/\.txt$/i.test(file.name) && file.type !== 'text/plain') throw new ImportError('format')

  const hash = await sha256(data)
  const d = await db()
  const same = await d.getFromIndex('books', 'hash', hash)
  if (same) return { book: same, duplicate: true }

  const p = zip ? await parseEpub(data.slice(0), onProgress) : parseTxt(data, file.name)
  const id = preset?.id && !(await d.get('books', preset.id)) ? preset.id : uid()
  let start = 0, startWords = 0
  const sections: SectionMeta[] = p.sections.map((x) => {
    const m = { chars: x.text.length, words: countWords(x.text), start, startWords }
    start += m.chars; startWords += m.words
    return m
  })
  const cover = p.cover && (await makeCover(id, p.cover.type, p.cover.data))
  const book: Book = {
    title: p.title, author: p.author, series: p.series, language: p.language, publisher: p.publisher, year: p.year, description: p.description,
    addedAt: Date.now(), status: 'unread', favorite: false, collections: [], ...preset,
    id, hash, format: zip ? 'epub' : 'txt', size: data.byteLength, sections, toc: p.toc, chars: start, words: startWords, hasCover: !!cover, css: p.css, fonts: p.fonts, engine: ENGINE,
  }
  onProgress(0.9)
  // One transaction: a book is either stored completely or not at all.
  const tx = d.transaction(['books', 'sections', 'resources', 'covers', 'files'], 'readwrite')
  const done = tx.done
  try {
    const ops: Promise<unknown>[] = []
    p.sections.forEach((x, i) => ops.push(tx.objectStore('sections').put({ bookId: id, i, html: x.html, text: x.text, blocks: x.blocks, kinds: x.kinds, skips: x.skips })))
    for (const r of p.resources) {
      const buf = r.data.byteLength === r.data.buffer.byteLength ? r.data.buffer : r.data.slice().buffer
      ops.push(tx.objectStore('resources').put({ bookId: id, path: r.path, type: r.type, data: buf as ArrayBuffer }))
    }
    if (cover) ops.push(tx.objectStore('covers').put(cover))
    ops.push(tx.objectStore('files').put({ bookId: id, name: file.name, data }), tx.objectStore('books').put(book))
    await Promise.all(ops)
    await done
  } catch (e) {
    done.catch(() => {})
    try { tx.abort() } catch { /* already aborted */ }
    throw isQuota(e) || isQuota(tx.error) ? new ImportError('quota') : e
  }
  changed('books')
  onProgress(1)
  return { book, duplicate: false }
}

/** Same title and author under a different file. */
export function similar(book: Book, books: Book[]) {
  const k = (b: Book) => (b.title + '|' + b.author).toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}|]/gu, '')
  return books.find((b) => b.id !== book.id && k(b) === k(book))
}
