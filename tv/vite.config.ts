import { defineConfig } from 'vite'

// The trial shows a built-in text and talks to nobody.
const csp = ["default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self'", "font-src 'self'", "base-uri 'none'", "form-action 'none'"].join('; ')

export default defineConfig({
  root: 'tv', base: './', publicDir: false,
  // TV browsers are often a few years behind phones.
  build: { outDir: '../dist/tv', emptyOutDir: true, target: 'chrome80', assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  plugins: [{ name: 'csp', apply: 'build', transformIndexHtml: (html) => html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`) }],
})
