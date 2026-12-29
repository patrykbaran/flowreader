import { openDB, type DBSchema, type IDBPDatabase, type StoreNames } from 'idb'
import type { Annotation, AppSettings, Book, BookState, Collection, Cover, Profile, Resource, SavedPosition, Session, SourceFile, StoredSection } from './types'

export interface Schema extends DBSchema {
  books: { key: string; value: Book; indexes: { hash: string } }
  sections: { key: [string, number]; value: StoredSection }
  resources: { key: [string, string]; value: Resource }
  covers: { key: string; value: Cover }
  files: { key: string; value: SourceFile }
  positions: { key: string; value: SavedPosition }
  states: { key: string; value: BookState }
  annotations: { key: string; value: Annotation; indexes: { bookId: string } }
  profiles: { key: string; value: Profile }
  collections: { key: string; value: Collection }
  sessions: { key: string; value: Session; indexes: { start: number } }
  kv: { key: string; value: { key: string; value: unknown } }
  /** Sentences already read aloud: [book, voice, section, start, end]. */
  speech: { key: [string, string, number, number, number]; value: { id: [string, string, number, number, number]; at: number; size: number; data: ArrayBuffer }; indexes: { age: [number, number] } }
  /** Unused since the translator was withdrawn in 1.2.2. It stays because phones already have it. */
  translations: { key: [string, number, number]; value: { id: [string, number, number]; text: string } }
}
export type Store = StoreNames<Schema>

export const DB_NAME = 'flowreader'
/**
 * Bump DB_VERSION and append a step; never edit a shipped one. Every step runs in the single upgrade
 * transaction, so an interrupted update leaves the previous version intact.
 */
const migrations: ((db: IDBPDatabase<Schema>) => void)[] = [
  (db) => {
    db.createObjectStore('books', { keyPath: 'id' }).createIndex('hash', 'hash')
    db.createObjectStore('sections', { keyPath: ['bookId', 'i'] })
    db.createObjectStore('resources', { keyPath: ['bookId', 'path'] })
    db.createObjectStore('covers', { keyPath: 'bookId' })
    db.createObjectStore('files', { keyPath: 'bookId' })
    db.createObjectStore('positions', { keyPath: 'bookId' })
    db.createObjectStore('states', { keyPath: 'bookId' })
    db.createObjectStore('annotations', { keyPath: 'id' }).createIndex('bookId', 'bookId')
    db.createObjectStore('profiles', { keyPath: 'id' })
    db.createObjectStore('collections', { keyPath: 'id' })
    db.createObjectStore('sessions', { keyPath: 'id' }).createIndex('start', 'start')
    db.createObjectStore('kv', { keyPath: 'key' })
  },
  // The size is part of the index, so all sizes can be added up without loading any sound.
  (db) => { db.createObjectStore('speech', { keyPath: 'id' }).createIndex('age', ['at', 'size']) },
  // From the withdrawn translator. Without this step the version would drop and 1.2 users could not open their library.
  (db) => { db.createObjectStore('translations', { keyPath: 'id' }) },
]
export const DB_VERSION = migrations.length

let handle: Promise<IDBPDatabase<Schema>> | null = null
export function db() {
  handle ??= openDB<Schema>(DB_NAME, DB_VERSION, {
    upgrade(d, from) { for (let v = from; v < DB_VERSION; v++) migrations[v](d) },
    // Another copy of the app wants to upgrade: let it.
    blocking(_c, _b, e) { (e.target as IDBDatabase).close(); handle = null },
    terminated() { handle = null },
  })
  handle.catch(() => { handle = null })
  return handle
}

// Change notifications for the UI.
const listeners = new Map<Store, Set<() => void>>()
export function onChange(stores: Store[], fn: () => void) {
  for (const s of stores) { if (!listeners.has(s)) listeners.set(s, new Set()); listeners.get(s)!.add(fn) }
  return () => { for (const s of stores) listeners.get(s)?.delete(fn) }
}
export function changed(...stores: Store[]) {
  const fns = new Set<() => void>()
  for (const s of stores) listeners.get(s)?.forEach((f) => fns.add(f))
  fns.forEach((f) => f())
}

export const isQuota = (e: unknown) => e instanceof DOMException && e.name === 'QuotaExceededError'

export async function put<S extends Store>(store: S, value: Schema[S]['value']) {
  await (await db()).put(store, value)
  changed(store)
}
export async function del<S extends Store>(store: S, key: Schema[S]['key']) {
  await (await db()).delete(store, key as never)
  changed(store)
}
/** Read, change and write one record in a single transaction. */
export async function patch<S extends Store>(store: S, key: Schema[S]['key'], fn: (v: Schema[S]['value']) => Schema[S]['value'] | void) {
  const tx = (await db()).transaction(store, 'readwrite')
  const cur = await tx.store.get(key as never)
  if (cur) await tx.store.put!((fn(cur as Schema[S]['value']) ?? cur) as never)
  await tx.done
  changed(store)
}

export const defaultApp: AppSettings = {
  appearance: 'auto', defaultProfile: 'classic', view: 'grid', sort: 'recent', dailyMinutes: 20, weeklyMinutes: 120, lastBackup: 0,
}
export async function getApp(): Promise<AppSettings> {
  return { ...defaultApp, ...((await (await db()).get('kv', 'app'))?.value as Partial<AppSettings> | undefined) }
}
export async function setApp(p: Partial<AppSettings>) {
  const tx = (await db()).transaction('kv', 'readwrite')
  const cur = (await tx.store.get('app'))?.value as Partial<AppSettings> | undefined
  await tx.store.put({ key: 'app', value: { ...cur, ...p } })
  await tx.done
  changed('kv')
}

const span = (id: string) => IDBKeyRange.bound([id], [id, []])
export async function deleteBook(id: string) {
  const tx = (await db()).transaction(['books', 'sections', 'resources', 'covers', 'files', 'positions', 'states', 'annotations', 'speech', 'translations'], 'readwrite')
  tx.objectStore('books').delete(id)
  tx.objectStore('sections').delete(span(id))
  tx.objectStore('resources').delete(span(id))
  tx.objectStore('speech').delete(span(id))
  tx.objectStore('translations').delete(span(id))
  for (const s of ['covers', 'files', 'positions', 'states'] as const) tx.objectStore(s).delete(id)
  const a = tx.objectStore('annotations')
  for (const k of await a.index('bookId').getAllKeys(id)) a.delete(k)
  await tx.done
  try { localStorage.removeItem('pos:' + id) } catch { /* storage unavailable */ }
  changed('books', 'positions', 'annotations')
}

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2))
