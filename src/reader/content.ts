import { db } from '../core/db'
import type { Book, StoredSection } from '../core/types'
import type { SectionDom } from './dom'

/** Lazy access to one open book: sections, images (blob URLs with reference counts) and embedded fonts. */
export class Content {
  book: Book
  private cache = new Map<number, Promise<StoredSection>>()
  private urls = new Map<string, { n: number; url: Promise<string> }>()
  private faces: FontFace[] | null = null
  private dead = false
  /** Sections currently in the page, for painting highlights. */
  readonly live = new Set<SectionDom>()
  onLive: () => void = () => {}
  constructor(book: Book) { this.book = book }

  section(i: number): Promise<StoredSection> {
    let p = this.cache.get(i)
    if (p) this.cache.delete(i)
    else p = db().then((d) => d.get('sections', [this.book.id, i])).then((s) => { if (!s) throw new Error('Brak sekcji ' + i); return s })
    p.catch(() => this.cache.delete(i))
    this.cache.set(i, p)
    if (this.cache.size > 8) this.cache.delete(this.cache.keys().next().value!)
    return p
  }
  acquire(path: string): Promise<string> {
    let e = this.urls.get(path)
    if (!e) {
      e = { n: 0, url: db().then((d) => d.get('resources', [this.book.id, path])).then((r) => (r && !this.dead ? URL.createObjectURL(new Blob([r.data], { type: r.type })) : '')) }
      this.urls.set(path, e)
    }
    e.n++
    return e.url
  }
  release(path: string) {
    const e = this.urls.get(path)
    if (e && --e.n <= 0) { this.urls.delete(path); void e.url.then((u) => u && URL.revokeObjectURL(u)) }
  }
  async loadFonts() {
    if (this.faces) return
    this.faces = []
    const d = await db()
    await Promise.all(this.book.fonts.map(async (f) => {
      try {
        const r = await d.get('resources', [this.book.id, f.path])
        if (!r || this.dead) return
        const face = new FontFace(f.family, r.data, { weight: f.weight, style: f.style })
        await face.load()
        if (this.dead) return
        document.fonts.add(face); this.faces!.push(face)
      } catch { /* a broken font falls back to the system serif */ }
    }))
  }
  destroy() {
    this.dead = true
    for (const e of this.urls.values()) void e.url.then((u) => u && URL.revokeObjectURL(u))
    this.urls.clear(); this.cache.clear()
    this.faces?.forEach((f) => document.fonts.delete(f))
  }
}
