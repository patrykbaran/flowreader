import { changed, db } from './db'
import type { Book, Position, SavedPosition } from './types'

/**
 * Crash-safe position storage. iOS can kill a web app without warning and an IndexedDB write started in
 * `pagehide` may never commit, so each change is first written synchronously to a tiny localStorage journal
 * and then to IndexedDB. On load the newer of the two wins.
 */
const key = (id: string) => 'pos:' + id
const timers = new Map<string, { t: ReturnType<typeof setTimeout>; p: SavedPosition }>()

export function savePosition(p: SavedPosition) {
  try { localStorage.setItem(key(p.bookId), JSON.stringify(p)) } catch { /* journal is best effort */ }
  const old = timers.get(p.bookId)
  if (old) { old.p = p; return }
  const entry = { p, t: setTimeout(() => void commit(p.bookId), 700) }
  timers.set(p.bookId, entry)
}
async function commit(id: string) {
  const e = timers.get(id)
  if (!e) return
  clearTimeout(e.t); timers.delete(id)
  await (await db()).put('positions', e.p)
  changed('positions')
}
export const flushPositions = () => Promise.all([...timers.keys()].map(commit))

const valid = (p: unknown): p is SavedPosition => {
  const v = p as SavedPosition
  return !!v && Number.isInteger(v.s) && Number.isInteger(v.o) && v.s >= 0 && v.o >= 0 && Number.isFinite(v.at)
}
function journal(id: string): SavedPosition | null {
  try { const v = JSON.parse(localStorage.getItem(key(id)) ?? 'null'); return valid(v) ? v : null } catch { return null }
}
export async function loadPosition(id: string): Promise<SavedPosition | null> {
  const a = journal(id)
  const b = (await (await db()).get('positions', id)) ?? null
  if (a && b) return a.at >= b.at ? a : b
  return a ?? b
}
/** Copies journal entries that never reached IndexedDB. Runs once at startup. */
export async function recoverJournal(ids: string[]) {
  const d = await db()
  let n = 0
  for (const id of ids) {
    const j = journal(id)
    if (!j) continue
    const s = await d.get('positions', id)
    if (!s || j.at > s.at) { await d.put('positions', j); n++ }
  }
  if (n) changed('positions')
}

export const fraction = (b: Book, p: Position) => {
  const m = b.sections[p.s]
  return !m || !b.chars ? 0 : Math.min(1, (m.start + Math.min(p.o, m.chars)) / b.chars)
}
export function atFraction(b: Book, f: number): Position {
  const c = Math.max(0, Math.min(b.chars - 1, Math.round(f * b.chars)))
  let s = b.sections.findIndex((m) => c < m.start + m.chars)
  if (s < 0) s = b.sections.length - 1
  return { s, o: c - b.sections[s].start }
}
/** Words from the start of the book, interpolated inside the section. */
export const wordsAt = (b: Book, p: Position) => {
  const m = b.sections[p.s]
  return m ? m.startWords + (m.chars ? (Math.min(p.o, m.chars) / m.chars) * m.words : 0) : 0
}
export const compare = (a: Position, b: Position) => a.s - b.s || a.o - b.o

export const CTX = 48
/** Finds where a saved position really is if section text no longer matches (e.g. after a parser upgrade). */
export async function healPosition(b: Book, p: SavedPosition, text: (s: number) => Promise<string>): Promise<Position> {
  if (p.s < b.sections.length) {
    const t = await text(p.s)
    if (!p.ctx || t.startsWith(p.ctx, p.o)) return { s: p.s, o: Math.min(p.o, t.length) }
  }
  for (const d of [0, -1, 1, -2, 2]) {
    const s = p.s + d
    if (s < 0 || s >= b.sections.length) continue
    const t = await text(s)
    const from = d === 0 ? Math.max(0, p.o - 4000) : 0
    const at = t.indexOf(p.ctx, from)
    if (at >= 0) return { s, o: at }
  }
  return atFraction(b, p.frac)
}
/** Index into toc of the entry that contains p, or -1. */
export function tocIndex(b: Book, p: Position) {
  let lo = 0, hi = b.toc.length
  while (lo < hi) { const m = (lo + hi) >> 1; if (compare(b.toc[m], p) <= 0) lo = m + 1; else hi = m }
  return lo - 1
}
/** End of the current chapter: the next TOC entry in another place, or the end of the book. */
export function chapterEnd(b: Book, p: Position): Position {
  for (let i = tocIndex(b, p) + 1; i < b.toc.length; i++) if (compare(b.toc[i], p) > 0) return b.toc[i]
  const s = b.sections.length - 1
  return { s, o: b.sections[s]?.chars ?? 0 }
}
