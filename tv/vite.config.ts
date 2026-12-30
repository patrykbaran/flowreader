import { defineConfig } from 'vite'

// Never part of the published site. Without an address the page shows a built-in text and talks to nobody, which the tests use. `tv/android/build.sh` sets it to the reader's own database.
const db = process.env.FLOW_DB ?? ''
if (db && !/^https:\/\/[a-z0-9.-]+\.(firebasedatabase\.app|firebaseio\.com)$/.test(db)) throw new Error('FLOW_DB is not a Firebase database address')
const csp = ["default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' blob:", ...(db ? ["connect-src 'self' https://*.firebasedatabase.app https://*.firebaseio.com"] : []), "font-src 'self'", "base-uri 'none'", "form-action 'none'"].join('; ')

export default defineConfig({
  root: 'tv', base: './', publicDir: false,
  define: { __DB__: JSON.stringify(db) },
  // TV browsers are often a few years behind phones.
  build: { outDir: process.env.FLOW_OUT ?? '../build/tv-web', emptyOutDir: true, target: 'chrome80', assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  plugins: [{ name: 'csp', apply: 'build', transformIndexHtml: (html) => html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`) }],
})
