import { useCallback, useEffect, useRef, useState } from 'react'
import { db, onChange, type Store } from '../core/db'

/** Re-runs an IndexedDB query whenever one of the stores changes. Returns undefined until the first result. */
export function useLive<T>(query: () => Promise<T>, stores: Store[], deps: unknown[] = []): T | undefined {
  const [v, set] = useState<T>()
  const q = useRef(query)
  q.current = query
  useEffect(() => {
    let live = true, run = 0
    const go = () => { const n = ++run; void q.current().then((r) => { if (live && n === run) set(r) }).catch((e) => console.error(e)) }
    go()
    const off = onChange(stores, go)
    return () => { live = false; off() }
    // eslint-disable-next-line
  }, deps)
  return v
}

const urls = new Map<string, string>()
export const dropCover = (id: string) => { const u = urls.get(id); if (u) URL.revokeObjectURL(u); urls.delete(id) }
/** Loads a cover once its element comes near the screen. */
export function useCover(id: string, has: boolean, version = 0) {
  const [url, set] = useState(() => urls.get(id) ?? '')
  const el = useRef<HTMLElement | null>(null)
  const io = useRef<IntersectionObserver | null>(null)
  const load = useCallback(() => {
    const u = urls.get(id)
    if (u) { set(u); return }
    void db().then((d) => d.get('covers', id)).then((c) => { if (c && !urls.has(id)) urls.set(id, URL.createObjectURL(new Blob([c.data], { type: c.type }))); set(urls.get(id) ?? '') })
  }, [id])
  const ref = useCallback((n: HTMLElement | null) => {
    io.current?.disconnect(); el.current = n
    if (!n || !has) return
    io.current = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { io.current?.disconnect(); load() } }, { rootMargin: '400px' })
    io.current.observe(n)
  }, [has, load])
  useEffect(() => { if (version) load() }, [version, load])
  return [url, ref] as const
}

export const plural = (n: number, one: string, few: string, many: string) => {
  const d = n % 10, h = n % 100
  return `${n.toLocaleString('pl')} ${n === 1 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many}`
}
export function duration(ms: number) {
  const m = Math.round(ms / 60_000)
  if (m < 1) return ms > 0 ? 'poniżej 1 min' : '0 min'
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} godz.${m % 60 ? ` ${m % 60} min` : ''}`
}
export const bytes = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toLocaleString('pl', { maximumFractionDigits: 1 })} MB` : `${(n / 1e9).toLocaleString('pl', { maximumFractionDigits: 1 })} GB`)
export const percent = (f: number) => `${f > 0 && f < 0.01 ? 1 : Math.floor(f * 100 + 1e-6)}%`
