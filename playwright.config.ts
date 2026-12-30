import { defineConfig } from '@playwright/test'
// The app is served by `vite preview` and reached as https://flowreader.test (see tests/proxy.mjs).
export default defineConfig({
  testDir: 'tests/e2e', timeout: 45_000, workers: 3, fullyParallel: true, reporter: 'list', retries: 0,
  expect: { timeout: 8000 },
  use: { baseURL: 'https://flowreader.test', ignoreHTTPSErrors: true, proxy: { server: 'http://127.0.0.1:4199' }, browserName: 'webkit',
    viewport: { width: 402, height: 874 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, serviceWorkers: 'allow', actionTimeout: 8000 },
  webServer: [
    { command: 'npx vite preview --port 4173 --strictPort', port: 4173, reuseExistingServer: true },
    { command: 'FLOW_OUT=../build/tv-trial npx vite build -c tv/vite.config.ts && FLOW_DB=https://test-db.europe-west1.firebasedatabase.app FLOW_OUT=../build/tv-test npx vite build -c tv/vite.config.ts && node tests/proxy.mjs 4173 4199', port: 4199, reuseExistingServer: true },
  ],
})
