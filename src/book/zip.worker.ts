import { unzipSync } from 'fflate'

// Limits protect against zip bombs. fflate inflates into a buffer of the size declared in the central
// directory and throws when the data is larger, so checking declared sizes is enough.
const MAX_ENTRIES = 20_000, MAX_ENTRY = 200 << 20, MAX_TOTAL = 700 << 20, MAX_RATIO = 250

self.onmessage = (e: MessageEvent<ArrayBuffer>) => {
  try {
    let n = 0, total = 0
    const files = unzipSync(new Uint8Array(e.data), {
      filter(f) {
        if (f.name.endsWith('/')) return false
        total += f.originalSize
        if (++n > MAX_ENTRIES || total > MAX_TOTAL || f.originalSize > MAX_ENTRY) throw new Error('unsafe')
        if (f.originalSize > (5 << 20) && f.originalSize / Math.max(1, f.size) > MAX_RATIO) throw new Error('unsafe')
        return !/\.(m4a|mp3|mp4|m4v|webm|ogg|js|smil)$/i.test(f.name)
      },
    })
    const out = Object.entries(files)
    // Stored entries can be views on the same buffer; copy those so every buffer is transferable once.
    const entries = out.map(([k, v]) => [k, v.byteLength === v.buffer.byteLength ? v : v.slice()] as const)
    postMessage({ entries }, { transfer: entries.map(([, v]) => v.buffer as ArrayBuffer) })
  } catch (x) {
    postMessage({ error: x instanceof Error && x.message === 'unsafe' ? 'unsafe' : 'corrupt' })
  }
}
