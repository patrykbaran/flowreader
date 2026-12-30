import { changed, db, deleteBook } from '../src/core/db'
import { loadPosition } from '../src/core/position'
import type { Book, SavedPosition, Session } from '../src/core/types'
import { invite, Room, unb64, type Command, type Handover, type Pair, type Part, type Sent, type TvState } from '../src/data/link'

export interface Hooks {
  /** Show this code, or null once the phone is connected. */
  code(c: string | null): void
  /** Progress of a book being fetched; null when it failed. */
  loading(title: string, f: number | null): void
  open(book: Book, pos: SavedPosition | null, start: Pick<Handover, 'mode' | 'wpm'> | null): Promise<void>
  /** The phone has moved on in the book that is open here. */
  place(p: SavedPosition): void
  command(c: Command): Promise<void> | void
  /** Nothing to read yet. */
  empty(): void
  state(): Omit<TvState, 'n' | 'on' | 'have' | 'need' | 'loading'>
}
const read = <T>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? 'null') as T | null } catch { return null } }
const write = (k: string, v: unknown) => { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)) }
/** Books kept on the television. The oldest go first. */
const KEEP = 5

/** The television's side of the link. */
export class Linked {
  private url: string
  private h: Hooks
  private pair = read<Pair>('para')
  private room: Room | null = null
  private end: (() => void) | null = null
  private n = read<number>('polecenie') ?? 0
  private got = read<number>('przekazano') ?? 0
  private have: string[] = []
  private need: string | null = null
  private loading: number | null = null
  private timer = 0
  private renew = 0
  private busy: Promise<unknown> = Promise.resolve()
  constructor(url: string, h: Hooks) { this.url = url; this.h = h }
  get paired() { return !!this.pair }

  async start() {
    this.have = (await (await db()).getAllKeys('books')) as string[]
    if (!this.pair) { await this.ask(); return }
    const last = read<string>('ksiazka'), book = last ? await (await db()).get('books', last) : undefined
    if (book) await this.h.open(book, await loadPosition(book.id), null); else this.h.empty()
    await this.listen()
  }
  /** Shows a code until a phone answers. A code lives ten minutes. */
  private async ask(): Promise<void> {
    clearTimeout(this.renew)
    try {
      const i = await invite(this.url, (p) => { clearTimeout(this.renew); this.pair = p; write('para', p); write('przekazano', null); this.got = 0; this.h.code(null); this.h.empty(); void this.listen() })
      this.h.code(i.code)
      this.renew = window.setTimeout(() => { i.stop(); void this.ask() }, 600_000)
    } catch (e) { console.warn(e); this.h.code(''); this.renew = window.setTimeout(() => void this.ask(), 5000) }
  }
  private async listen() {
    const r = (this.room = await Room.open(this.pair!))
    this.end = r.watch('p', (name, v) => {
      if (v === null || this.room !== r) return
      if (name === 'bye') { void this.forget(); return }
      // Downloads must not hold up the remote.
      if (name === 'book') { this.busy = this.busy.then(() => this.take(v as Handover)).catch((e) => console.warn(e)); return }
      if (name === 'pos') { this.busy = this.busy.then(async () => { const p = v as SavedPosition; this.h.place({ ...p, at: p.at - (await r.offset()) }) }); return }
      if (name === 'do') return this.obey(v as Sent)
    })
    await this.tell()
  }
  private async obey(c: Sent) {
    if (c.n <= this.n) return
    this.n = c.n; write('polecenie', c.n)
    // A command given while the connection was down still counts; one left from yesterday only gets an answer.
    if (c.do !== 'hello' && Date.now() + (await this.room!.offset()) - c.at < 10_000) await this.h.command(c)
    await this.tell()
  }
  private async take(m: Handover) {
    if (m.at === this.got) return
    const d = await db(), r = this.room!, id = m.book.id
    if (m.parts) {
      const parts: Part[] = []
      let next = 0
      this.loading = 0; this.h.loading(m.book.title, 0); void this.tell()
      try {
        const work = async () => { while (next < m.parts) { const i = next++, p = await this.retry(() => r.get<Part>(`s/${id}/${i}`)); if (!p) throw new Error('missing part ' + i); parts.push(p); this.loading = parts.length / m.parts; this.h.loading(m.book.title, this.loading) } }
        await Promise.all([work(), work(), work()])
        await deleteBook(id)
        const tx = d.transaction(['books', 'sections', 'resources'], 'readwrite')
        for (const p of parts) {
          for (const s of p.sections ?? []) void tx.objectStore('sections').put(s)
          for (const x of p.images ?? []) void tx.objectStore('resources').put({ bookId: id, path: x.path, type: x.type, data: unb64(x.data).buffer })
        }
        void tx.objectStore('books').put({ ...m.book, openedAt: Date.now() })
        await tx.done
        changed('books')
      } catch (e) {
        console.warn(e)
        this.need = id; this.loading = null; this.h.loading('', null); await this.tell(); return
      }
      this.loading = null
      // The database only passes books on.
      void r.del('s/' + id).catch(() => {})
    }
    const book = await d.get('books', id)
    this.got = m.at; write('przekazano', m.at)
    if (!book) { this.need = id; await this.tell(); return }
    this.need = null; write('ksiazka', id)
    await d.put('books', { ...book, openedAt: Date.now() })
    const old = (await d.getAll('books')).sort((a, b) => (b.openedAt ?? 0) - (a.openedAt ?? 0)).slice(KEEP)
    for (const b of old) await deleteBook(b.id)
    this.have = (await d.getAllKeys('books')) as string[]
    const sent = { ...m.pos, at: m.pos.at - (await r.offset()) }, own = await loadPosition(id)
    await this.h.open(book, own && own.at > sent.at ? own : sent, m)
    await this.tell()
  }
  private async retry<T>(f: () => Promise<T>) { for (let i = 0; ; i++) try { return await f() } catch (e) { if (i > 3) throw e; await new Promise((r) => setTimeout(r, 1000 * 2 ** i)) } }

  /** Reports the state to the phone. */
  async tell(on = true, leaving = false) {
    const r = this.room
    clearTimeout(this.timer)
    if (!r) return
    const s = this.h.state(), pos = s.pos && { ...s.pos, at: s.pos.at + (await r.offset()) }
    const v: TvState = { ...s, pos, n: this.n, on, have: this.have, need: this.need, loading: this.loading }
    try { await r.put('tv', v, leaving) } catch (e) { console.warn(e) }
  }
  /** Reports soon; many changes in a row make one report. */
  soon(ms = 150) { clearTimeout(this.timer); this.timer = window.setTimeout(() => void this.tell(), ms) }
  log(s: Session) { if (this.room && s.active > 5000) void this.room.put('log/' + s.id, { ...s, words: Math.round(s.words) }).catch(() => {}) }

  /** Ends the pairing and shows a new code. */
  async forget() {
    const r = this.room
    this.end?.(); this.end = null; this.room = null; this.pair = null; clearTimeout(this.timer)
    for (const k of ['para', 'przekazano', 'ksiazka']) write(k, null)
    if (r) void r.del('p').then(() => Promise.all(['tv', 's', 'log', 't'].map((p) => r.del(p)))).catch(() => {})
    for (const id of this.have) await deleteBook(id)
    this.have = []; this.need = null
    await this.ask()
  }
}
