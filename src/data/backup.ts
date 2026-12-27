import { Zip, ZipPassThrough, inflateSync, strToU8 } from 'fflate'
import { importFile } from '../book/import'
import { changed, db, getApp, setApp, uid } from '../core/db'
import type { Annotation, AppSettings, Book, BookState, Collection, Mode, Profile, SavedPosition, Session, Status } from '../core/types'
import { cleanSettings } from './profiles'

type BookMeta = Omit<Book, 'sections' | 'toc' | 'css' | 'fonts'> & { file: string }
interface Payload {
  app: 'flowreader'; format: 1; createdAt: number
  books?: BookMeta[]; positions?: SavedPosition[]; states?: BookState[]; annotations?: Annotation[]; collections?: Collection[]; sessions?: Session[]
  profiles: Profile[]; settings?: AppSettings
}
const stamp = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/** Full backup: a plain ZIP with the original book files and one JSON document. */
export async function createBackup(onProgress: (f: number) => void = () => {}): Promise<File> {
  const d = await db()
  const books = await d.getAll('books')
  let parts: BlobPart[] = [], pending = 0
  const zip = new Zip((err, chunk) => { if (err) throw err; parts.push(chunk as BlobPart); pending += chunk.length })
  const add = (name: string, data: Uint8Array) => {
    const f = new ZipPassThrough(name)
    zip.add(f); f.push(data, true)
    // Folding chunks into a Blob lets the browser move them out of memory.
    if (pending > 32 << 20) { parts = [new Blob(parts)]; pending = 0 }
  }
  const metas: BookMeta[] = []
  for (let i = 0; i < books.length; i++) {
    const { sections: _s, toc: _t, css: _c, fonts: _f, ...m } = books[i]
    const src = await d.get('files', m.id)
    if (!src) continue
    const file = `books/${m.id}.${m.format}`
    add(file, new Uint8Array(src.data))
    const cover = await d.get('covers', m.id)
    if (cover) add(`covers/${m.id}`, new Uint8Array(cover.data))
    metas.push({ ...m, file })
    onProgress((i + 1) / (books.length + 1))
  }
  const payload: Payload = {
    app: 'flowreader', format: 1, createdAt: Date.now(), books: metas, positions: await d.getAll('positions'), states: await d.getAll('states'), annotations: await d.getAll('annotations'),
    collections: await d.getAll('collections'), sessions: await d.getAll('sessions'), profiles: await d.getAll('profiles'), settings: await getApp(),
  }
  add('backup.json', strToU8(JSON.stringify(payload)))
  zip.end()
  onProgress(1)
  return new File(parts, `FlowReader ${stamp()}.zip`, { type: 'application/zip' })
}
export async function exportProfiles(): Promise<File> {
  const p: Payload = { app: 'flowreader', format: 1, createdAt: Date.now(), profiles: await (await db()).getAll('profiles') }
  return new File([JSON.stringify(p, null, 2)], `FlowReader profile ${stamp()}.json`, { type: 'application/json' })
}

/** Hands a file to the system share sheet ("Save to Files" on iOS), or downloads it where sharing is missing. */
export async function saveFile(f: File): Promise<boolean> {
  if (navigator.canShare?.({ files: [f] }) && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ files: [f] }); return true } catch (e) { if ((e as Error).name === 'AbortError') return false }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(f); a.download = f.name
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
  return true
}

/** Reads entries by slicing the file, so a large backup never has to fit in memory. */
export async function readZip(b: Blob): Promise<Map<string, () => Promise<Uint8Array>>> {
  const bytes = async (a: number, z: number) => new Uint8Array(await b.slice(a, z).arrayBuffer())
  const tail = await bytes(Math.max(0, b.size - 66_000), b.size)
  let e = tail.length - 22
  while (e >= 0 && !(tail[e] === 0x50 && tail[e + 1] === 0x4b && tail[e + 2] === 5 && tail[e + 3] === 6)) e--
  if (e < 0) throw new Error('zip')
  const tv = new DataView(tail.buffer, e)
  const cd = await bytes(tv.getUint32(16, true), tv.getUint32(16, true) + tv.getUint32(12, true))
  const v = new DataView(cd.buffer), out = new Map<string, () => Promise<Uint8Array>>()
  for (let p = 0; p + 46 <= cd.length && v.getUint32(p, true) === 0x02014b50;) {
    const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), size = v.getUint32(p + 24, true)
    const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), at = v.getUint32(p + 42, true)
    out.set(new TextDecoder().decode(cd.subarray(p + 46, p + 46 + nl)), async () => {
      if (size > 400 << 20) throw new Error('zip')
      const h = new DataView((await bytes(at, at + 30)).buffer)
      const from = at + 30 + h.getUint16(26, true) + h.getUint16(28, true)
      const raw = await bytes(from, from + csize)
      return method === 0 ? raw : inflateSync(raw, { out: new Uint8Array(size) })
    })
    p += 46 + nl + xl + cl
  }
  return out
}

const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.slice(0, max) : '')
const int = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d)
const arr = <T>(v: T[] | undefined): T[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [])
const MODES: Mode[] = ['classic', 'auto', 'rsvp', 'voice'], STATUS: Status[] = ['unread', 'reading', 'finished']
export interface RestoreResult { books: number; skipped: number; failed: number; profiles: number }

async function readPayload(f: File): Promise<{ p: Payload; zip: Awaited<ReturnType<typeof readZip>> | null }> {
  const bad = new Error('To nie jest kopia zapasowa FlowReader.')
  try {
    const head = new Uint8Array(await f.slice(0, 2).arrayBuffer())
    const zip = head[0] === 0x50 ? await readZip(f) : null
    const text = zip ? new TextDecoder().decode(await zip.get('backup.json')!()) : await f.text()
    const p = JSON.parse(text) as Payload
    if (p.app !== 'flowreader' || !Array.isArray(p.profiles)) throw bad
    if (p.format !== 1) throw new Error('Kopia pochodzi z nowszej wersji aplikacji.')
    return { p, zip }
  } catch (e) { throw e instanceof Error && /Kopia/.test(e.message) ? e : bad }
}

/**
 * Merges a backup into the library. Nothing is deleted: existing books stay and the newer position wins.
 * Book files go through the normal import, so their content is sanitized again.
 */
export async function restore(f: File, onProgress: (f: number) => void = () => {}): Promise<RestoreResult> {
  const { p, zip } = await readPayload(f)
  const d = await db(), res: RestoreResult = { books: 0, skipped: 0, failed: 0, profiles: 0 }
  const ids = new Map<string, string>()
  const cols = arr(p.collections).map((c) => ({ id: str(c.id, 64), name: str(c.name, 80), order: int(c.order) })).filter((c) => c.id && c.name)
  for (const c of cols) if (!(await d.get('collections', c.id))) await d.put('collections', c)

  const profileIds = new Map<string, string>()
  const have = new Map((await d.getAll('profiles')).map((x) => [x.id, x]))
  let order = Math.max(-1, ...[...have.values()].map((x) => x.order)) + 1
  for (const x of arr(p.profiles)) {
    const id = str(x.id, 64), name = str(x.name, 60) || 'Profil', settings = cleanSettings(x.settings)
    const cur = have.get(id)
    // Already here, possibly under the name an earlier restore gave it.
    const twin = [...have.values()].find((h) => (h.name === name || h.name === name + ' (z kopii)') && JSON.stringify(cleanSettings(h.settings)) === JSON.stringify(settings))
    if (twin) { profileIds.set(id, twin.id); continue }
    // Same id but edited on both sides: keep both.
    const nid = !id || cur ? uid() : id
    await d.put('profiles', { id: nid, name: cur && cur.name === name ? name + ' (z kopii)' : name, order: order++, settings })
    profileIds.set(id, nid); res.profiles++
  }

  const books = arr(p.books)
  for (let i = 0; i < books.length; i++) {
    const m = books[i]
    try {
      const data = await zip?.get(str(m.file))?.()
      if (!data) throw new Error('missing')
      const cover = await zip?.get('covers/' + m.id)?.()
      const { book, duplicate } = await importFile(new File([data as BlobPart], str(m.title, 200) + (m.format === 'txt' ? '.txt' : '.epub')), undefined, {
        id: str(m.id, 64), title: str(m.title) || 'Bez tytułu', author: str(m.author), series: str(m.series) || undefined, language: str(m.language, 12), publisher: str(m.publisher) || undefined, year: str(m.year, 10) || undefined,
        description: str(m.description, 4000) || undefined, addedAt: int(m.addedAt, Date.now()), openedAt: int(m.openedAt) || undefined, finishedAt: int(m.finishedAt) || undefined,
        status: STATUS.includes(m.status) ? m.status : 'unread', favorite: m.favorite === true, collections: Array.isArray(m.collections) ? m.collections.filter((c) => cols.some((x) => x.id === c)) : [],
        profileId: m.profileId && profileIds.get(m.profileId),
      })
      ids.set(m.id, book.id)
      if (duplicate) res.skipped++
      else {
        res.books++
        if (cover) { await d.put('covers', { bookId: book.id, type: 'image/jpeg', data: cover.slice().buffer as ArrayBuffer }); if (!book.hasCover) await d.put('books', { ...book, hasCover: true }) }
      }
    } catch (e) {
      if (e instanceof Error && 'code' in e && e.code === 'quota') throw e
      res.failed++
    }
    onProgress((i + 1) / books.length)
  }

  for (const x of arr(p.positions)) {
    const bookId = ids.get(x.bookId)
    if (!bookId || !Number.isInteger(x.s) || !Number.isInteger(x.o)) continue
    const cur = await d.get('positions', bookId)
    if (!cur || cur.at < int(x.at)) await d.put('positions', { bookId, s: int(x.s), o: int(x.o), ctx: str(x.ctx, 100), frac: Math.min(1, int(x.frac)), mode: MODES.includes(x.mode) ? x.mode : 'classic', at: int(x.at) })
  }
  for (const x of arr(p.states)) {
    const bookId = ids.get(x.bookId), profileId = profileIds.get(x.profileId)
    if (bookId && profileId && !(await d.get('states', bookId))) {
      const full = cleanSettings(x.draft), keys = Object.keys(x.draft ?? {}).filter((k) => k in full)
      await d.put('states', { bookId, profileId, mode: MODES.includes(x.mode) ? x.mode : 'classic', translate: x.translate === true, draft: Object.fromEntries(keys.map((k) => [k, full[k as keyof typeof full]])) })
    }
  }
  for (const x of arr(p.annotations)) {
    const bookId = ids.get(x.bookId)
    if (bookId && str(x.id, 64) && !(await d.get('annotations', x.id)))
      await d.put('annotations', { id: str(x.id, 64), bookId, type: x.type === 'bookmark' ? 'bookmark' : 'highlight', s: int(x.s), o: int(x.o), end: int(x.end), text: str(x.text, 2000), note: str(x.note, 10_000), createdAt: int(x.createdAt) })
  }
  for (const x of arr(p.sessions)) {
    if (!str(x.id, 64) || !MODES.includes(x.mode) || (await d.get('sessions', x.id))) continue
    await d.put('sessions', { id: str(x.id, 64), bookId: ids.get(x.bookId) ?? str(x.bookId, 64), title: str(x.title), mode: x.mode, start: int(x.start), end: int(x.end), active: int(x.active), words: int(x.words),
      tempo: (Array.isArray(x.tempo) ? x.tempo : []).filter((t) => Array.isArray(t) && t.length === 2).slice(0, 200).map((t) => [int(t[0]), int(t[1])]) })
  }
  if (p.settings) await setApp({ dailyMinutes: Math.min(600, int(p.settings.dailyMinutes, 20)), weeklyMinutes: Math.min(4200, int(p.settings.weeklyMinutes, 120)) })
  changed('books', 'positions', 'annotations', 'profiles', 'collections', 'sessions')
  return res
}
