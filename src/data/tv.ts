import { changed, db, onChange, patch } from '../core/db'
import { flushPositions, loadPosition, savePosition } from '../core/position'
import type { Book, SavedPosition, Session, StoredSection } from '../core/types'
import { b64, join, LinkError, Room, type Command, type Handover, type Pair, type Part, type TvState } from './link'

/** The phone's side of the television: sends the book, plays the remote and keeps one shared place. */
export interface TvSnapshot {
  paired: boolean
  state: TvState | null
  /** The television answered lately. */
  here: boolean
  /** A command is on its way and may still be answered. */
  waiting: boolean
  /** Share of the book already sent, or null. */
  sending: number | null
  problem: string
}

// localStorage, not the database: a backup must never carry the secret.
const read = <T>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') as T | null } catch { return null } }
const write = (k: string, v: unknown) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)) } catch { /* pairing is lost with the storage */ } }
export const savedAddress = () => read<string>('tv-adres') ?? ''
export const saveAddress = (u: string) => write('tv-adres', u || null)

const GONE = 'Telewizor został rozłączony. Połącz go ponownie w Ustawieniach.'
const PART = 200_000, IMAGE = 4 << 20, IMAGES = 24 << 20
const span = (id: string) => IDBKeyRange.bound([id], [id, []])

class Television {
  private pair = read<Pair>('tv-para')
  private room: Promise<Room> | null = null
  private snap: TvSnapshot = { paired: !!this.pair, state: null, here: false, waiting: false, sending: null, problem: '' }
  private subs = new Set<() => void>()
  private users = 0
  private stop: (() => void) | null = null
  private n = 0
  private sent = 0
  private late = 0
  private line: Promise<unknown> = Promise.resolve()
  /** The reader takes over a place that arrives while its book is open. */
  private takers = new Set<(p: SavedPosition) => boolean>()

  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f) } }
  get = () => this.snap
  private set(p: Partial<TvSnapshot>) { this.snap = { ...this.snap, ...p }; this.subs.forEach((f) => f()) }
  private open() { if (!this.pair) throw new LinkError('Telewizor nie jest połączony.', 'silent'); return (this.room ??= Room.open(this.pair)) }
  private fail(e: unknown) { if (this.pair) this.set({ problem: e instanceof LinkError ? e.message : 'Coś poszło nie tak. Spróbuj ponownie.' }); if (!(e instanceof LinkError)) console.error(e) }

  async connect(url: string, code: string) {
    const p = await join(url, code)
    this.pair = p; this.room = null; write('tv-para', p); write('tv-wspolne', null); saveAddress(url)
    this.set({ paired: true, state: null, problem: '' })
  }
  async disconnect() {
    const room = await this.open()
    this.stop?.(); this.stop = null
    this.pair = null; this.room = null; write('tv-para', null); write('tv-wspolne', null)
    this.set({ paired: false, state: null, here: false, problem: '' })
    // The television clears the room when it reads this, now or the next time it is turned on.
    try { await room.put('p/bye', true); for (const p of ['s', 'log', 'p/book', 'p/pos', 'p/do']) await room.del(p) } catch { /* the television can also be disconnected on its own screen */ }
  }

  // --- live connection, only while the remote is on the screen ---
  use() {
    this.users++
    if (!this.stop && this.pair) {
      let dead = false, end = () => {}
      this.stop = () => { dead = true; end(); clearTimeout(this.late) }
      void this.open().then((r) => { if (!dead) end = r.watch('tv', (_n, v) => this.heard(v as TvState | null), (up) => this.set({ problem: up ? '' : 'Brak połączenia z bazą.' })) })
    }
    return () => { if (!--this.users) { this.stop?.(); this.stop = null; this.set({ here: false, problem: '' }) } }
  }
  private heard(s: TvState | null) {
    // A paired television always has a state, so an empty one means it was disconnected on its own screen.
    if (!s) { clearTimeout(this.late); this.set({ state: null, here: false, waiting: false, problem: GONE }); return }
    if (s.n >= this.sent) clearTimeout(this.late)
    // An answer from before the last command would make the buttons flicker back.
    if (s.n < this.sent && this.snap.state && this.snap.here) return
    this.set({ state: s, here: s.on && s.n >= this.sent, waiting: s.n < this.sent && this.snap.waiting })
  }
  /** Shows the expected result at once; the television's answer confirms or corrects it. */
  send(c: Command, guess: Partial<TvState> = {}) {
    const n = (this.n = Math.max(this.n + 1, Date.now()))
    this.sent = n
    this.set({ waiting: true, state: this.snap.state && { ...this.snap.state, ...guess } })
    clearTimeout(this.late); this.late = window.setTimeout(() => this.set({ here: false, waiting: false }), 5000)
    this.line = this.line.then(async () => { const r = await this.open(); await r.put('p/do', { ...c, n, at: Date.now() + (await r.offset()) }) }).catch((e) => this.fail(e))
    return this.line
  }

  // --- one place ---
  onPlace(f: (p: SavedPosition) => boolean) { this.takers.add(f); return () => { this.takers.delete(f) } }
  private near(p: SavedPosition) { const q = read<SavedPosition>('tv-wspolne'); return !!q && q.bookId === p.bookId && q.s === p.s && Math.abs(q.o - p.o) < 200 }
  /** Takes over the television's place if it is newer than the phone's. */
  async adopt(p: SavedPosition | null) {
    if (!p) return false
    const d = await db()
    if (!(await d.get('books', p.bookId)) || this.near(p)) return false
    const at = p.at - (await (await this.open()).offset()), mine = await loadPosition(p.bookId)
    if (mine && mine.at >= at) return false
    write('tv-wspolne', p)
    const mapped = { ...p, at }
    let taken = false
    for (const f of this.takers) taken = f(mapped) || taken
    if (!taken) { savePosition(mapped); await flushPositions() }
    await patch('books', p.bookId, (b) => { if (b.status === 'unread') b.status = 'reading'; if (p.frac >= 0.997 && b.status !== 'finished') { b.status = 'finished'; b.finishedAt = at } })
    return true
  }
  /** Fetches what happened on the television while this app was closed. */
  async pull() {
    if (!this.pair) return
    const r = await this.open(), s = await r.get<TvState>('tv')
    if (s) this.set({ state: s })
    await this.adopt(s?.pos ?? null)
    const list = await r.all<Session>('log')
    if (!list.length) return
    const d = await db()
    for (const [k, x] of list) {
      const old = await d.get('sessions', x.id)
      if (!old || old.active < x.active) await d.put('sessions', x)
      await r.del('log/' + k)
    }
    changed('sessions')
  }
  /** Tells the television where the phone is now, if it has this book and the place is really the phone's own. */
  private async push(leaving = false) {
    const id = this.snap.state?.book
    if (!this.pair || !id || this.snap.sending !== null) return
    if (!leaving) await flushPositions()
    const p = await loadPosition(id)
    if (!p || this.near(p)) return
    const r = await this.open()
    write('tv-wspolne', p)
    try { await r.put('p/pos', { ...p, at: p.at + (await r.offset()) }, leaving) } catch (e) { write('tv-wspolne', null); throw e }
  }
  /** Called once at startup. */
  start() {
    let t = 0
    const quiet = (p: Promise<unknown>) => void p.catch(() => { /* offline: the next chance comes with the next change */ })
    onChange(['positions'], () => { if (!this.pair) return; clearTimeout(t); t = window.setTimeout(() => quiet(this.push()), 3000) })
    // First listen, then speak: a newer place from the television must not be overwritten.
    const both = () => quiet(this.pull().then(() => this.push()))
    document.addEventListener('visibilitychange', () => { if (!this.pair) return; if (document.hidden) quiet(this.push(true)); else both() })
    if (this.pair) both()
  }

  // --- the book ---
  /** Opens a book on the television, sending it first if the television does not have it. */
  async show(book: Book, mode: 'auto' | 'rsvp', wpm: Handover['wpm']) {
    if (this.snap.sending !== null) return
    this.set({ problem: '' })
    try {
      const r = await this.open()
      const s = await r.get<TvState>('tv')
      this.heard(s)
      if (!s) return
      if (s?.pos?.bookId === book.id) await this.adopt(s.pos)
      await flushPositions()
      const pos = (await loadPosition(book.id)) ?? { bookId: book.id, s: 0, o: 0, ctx: '', frac: 0, mode, at: 0 }
      if (s?.book === book.id && s.need !== book.id && s.have.includes(book.id)) { await this.push(); await this.send({ do: 'hello' }); return }
      const parts = s?.have.includes(book.id) && s.need !== book.id ? 0 : await this.upload(r, book)
      const sent: Handover = { at: Date.now(), book: { ...book, fonts: [], collections: [], description: undefined }, parts, pos: { ...pos, at: pos.at + (await r.offset()) }, mode, wpm }
      write('tv-wspolne', pos)
      await r.put('p/book', sent)
      this.set({ sending: null })
      await this.send({ do: 'hello' })
    } catch (e) { this.set({ sending: null }); this.fail(e) }
  }
  private async upload(r: Room, book: Book) {
    this.set({ sending: 0 })
    const d = await db(), sections = await d.getAll('sections', span(book.id)), jobs: (() => Promise<Part>)[] = []
    let group: StoredSection[] = [], size = 0
    const flush = () => { if (group.length) { const g = group; jobs.push(async () => ({ sections: g })) } group = []; size = 0 }
    for (const s of sections) { group.push(s); size += s.html.length + s.text.length; if (size > PART) flush() }
    flush()
    const used = new Set(sections.flatMap((s) => [...s.html.matchAll(/data-src="([^"]*)"/g)].map((m) => m[1].replace(/&amp;/g, '&'))))
    let total = 0
    for (const path of used) {
      const x = await d.get('resources', [book.id, path])
      if (!x || !x.type.startsWith('image/') || x.data.byteLength > IMAGE || (total += x.data.byteLength) > IMAGES) continue
      jobs.push(async () => { const y = (await d.get('resources', [book.id, path]))!; return { images: [{ path, type: y.type, data: b64(new Uint8Array(y.data)) }] } })
    }
    let done = 0, next = 0
    const work = async () => { while (next < jobs.length) { const i = next++; await r.put(`s/${book.id}/${i}`, await jobs[i]()); this.set({ sending: ++done / jobs.length }) } }
    await Promise.all([work(), work(), work()])
    return jobs.length
  }
}
export const tv = new Television()
