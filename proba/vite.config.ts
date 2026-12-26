import { defineConfig } from 'vite'

// The trial is the only page allowed to reach the network: it downloads the voice model from Hugging Face.
const csp = [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self'", "media-src blob:", "worker-src 'self'",
  "connect-src 'self' https://huggingface.co https://*.hf.co", "base-uri 'none'", "form-action 'none'",
].join('; ')

export default defineConfig({
  root: 'proba', base: './', publicDir: false,
  worker: { format: 'es' },
  build: { outDir: '../dist/lektor', emptyOutDir: true, target: 'safari18', assetsInlineLimit: 0, modulePreload: { polyfill: false }, chunkSizeWarningLimit: 3000 },
  plugins: [{ name: 'csp', apply: 'build', transformIndexHtml: (html) => html.replace('<meta charset="utf-8" />', `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`) }],
})
