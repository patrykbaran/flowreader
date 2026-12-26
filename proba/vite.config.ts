import { defineConfig } from 'vite'

// The trial is the only page allowed to reach the network: it sends the text being listened to, and nothing else, to Google's speech service.
const csp = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self'", "media-src blob:",
  "connect-src https://texttospeech.googleapis.com", "base-uri 'none'", "form-action 'none'",
].join('; ')

export default defineConfig({
  root: 'proba', base: './', publicDir: false,
  build: { outDir: '../dist/lektor', emptyOutDir: true, target: 'safari18', assetsInlineLimit: 0, modulePreload: { polyfill: false } },
  plugins: [{ name: 'csp', apply: 'build', transformIndexHtml: (html) => html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`) }],
})
