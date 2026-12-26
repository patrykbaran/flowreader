// Written into dist/ by vite.config.ts with the version and file list filled in.
const CACHE = 'flowreader-__VERSION__'
const FILES = __FILES__

// All files of a version are cached together; a partial download never becomes active.
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('flowreader-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('message', (e) => { if (e.data === 'activate') self.skipWaiting() })
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (e.request.method !== 'GET' || u.origin !== location.origin) return
  // Only the app's own page works offline; other pages in this folder, like the voice trial, go to the network.
  const home = new URL('./', location).pathname
  if (e.request.mode === 'navigate' && u.pathname !== home && u.pathname !== home + 'index.html') return
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })
    return hit ?? fetch(e.request)
  }))
})
