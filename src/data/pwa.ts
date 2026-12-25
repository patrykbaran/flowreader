let waiting: ServiceWorker | null = null
const subs = new Set<() => void>()
export const update = {
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f) } },
  available: () => waiting !== null,
  /** Activates the downloaded version. Only ever called from a tap, never while reading. */
  apply() { waiting?.postMessage('activate') },
}
export function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return
  let had = !!navigator.serviceWorker.controller
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) location.reload(); had = true })
  void navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((r) => {
    const ready = (w: ServiceWorker | null) => { if (w && navigator.serviceWorker.controller) { waiting = w; subs.forEach((f) => f()) } }
    ready(r.waiting)
    r.addEventListener('updatefound', () => { const w = r.installing; w?.addEventListener('statechange', () => { if (w.state === 'installed') ready(w) }) })
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && navigator.onLine) void r.update().catch(() => {}) })
  }).catch(() => { /* offline support is unavailable, the app still works */ })
}
