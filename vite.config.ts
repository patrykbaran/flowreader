import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'

// Two outside addresses, both off until the reader sets them up: the narrator's, which gets the sentence being listened to,
// and the reader's own Firebase database, which carries encrypted books to the television.
const csp = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' blob: data:", "font-src 'self' data:", "connect-src 'self' https://texttospeech.googleapis.com https://*.firebasedatabase.app https://*.firebaseio.com", "media-src blob:",
  "worker-src 'self'", "manifest-src 'self'", "base-uri 'none'", "form-action 'none'",
].join('; ')

/** Injects the CSP into the built page and writes sw.js with the exact list of files to keep offline. */
function pwa(): Plugin {
  return {
    name: 'flowreader-pwa', apply: 'build',
    transformIndexHtml: (html) => html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`),
    generateBundle: { order: 'post', handler(_o, bundle) {
      const pub = readdirSync('public').filter((f) => !f.startsWith('.') && f !== '_headers')
      const files = [...Object.keys(bundle).filter((f) => !f.endsWith('.map')), ...pub].filter((f) => f !== 'index.html')
      const h = createHash('sha256')
      for (const f of Object.keys(bundle).sort()) { const b = bundle[f]; h.update(f).update(b.type === 'chunk' ? b.code : b.source) }
      for (const f of pub) h.update(readFileSync('public/' + f))
      const sw = readFileSync('src/sw.js', 'utf8')
      h.update(sw)
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw.replace('__VERSION__', h.digest('hex').slice(0, 12)).replace('__FILES__', JSON.stringify(['./', ...files])) })
    } },
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), pwa()],
  worker: { format: 'es' },
  // `tailscale serve` reaches the preview under the computer's own HTTPS name.
  preview: { allowedHosts: ['.ts.net'] },
  build: { target: 'safari17', assetsInlineLimit: 0, modulePreload: { polyfill: false } },
})
