// Test-only HTTPS front for a local HTTP server.
// Playwright's WebKit on some macOS 26 machines never completes direct loopback requests, but proxied ones work.
// Every CONNECT is answered by a local TLS server (throwaway self-signed certificate) that forwards to `target`,
// so https://flowreader.test behaves like the production origin: secure context, service worker, crypto.subtle.
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { firebase } from './firebase.mjs'

// The television's page, built with a database address, has its own test host. The database answers under /__db on both
// hosts, because browsers never accept a throwaway certificate for a real .app address. The page without an address,
// with its built-in text, is at /tv/ on the main host.
const TV = 'tv.flowreader.test', types = { html: 'text/html', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2' }
const base = firebase()
function tv(root, url, res) {
  const p = path.join(root, path.normalize(new URL(url, 'https://x').pathname).replace(/\/$/, '/index.html'))
  if (!fs.existsSync(p)) { res.statusCode = 404; res.end(); return }
  res.setHeader('content-type', types[p.split('.').pop()] ?? 'application/octet-stream'); fs.createReadStream(p).pipe(res)
}

export async function startProxy({ target, port = 0 }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowreader-tls-'))
  const key = path.join(dir, 'key.pem'), cert = path.join(dir, 'cert.pem')
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=flowreader.test',
    '-addext', 'subjectAltName=DNS:flowreader.test,DNS:*.flowreader.test', '-keyout', key, '-out', cert], { stdio: 'ignore' })
  const tls = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
    if (req.url.startsWith('/__db/')) {
      req.url = req.url.slice(5)
      // For tests only: everything the database holds.
      if (req.url === '/__dump') res.end(base.dump()); else base.handle(req, res)
      return
    }
    if (req.headers.host === TV) { tv('build/tv-test', req.url, res); return }
    if (req.url.startsWith('/tv/')) { tv('build/tv-trial', req.url.slice(3), res); return }
    const up = http.request({ host: 'localhost', port: target, path: req.url, method: req.method, headers: { ...req.headers, host: 'localhost' } }, (r) => {
      res.writeHead(r.statusCode, r.headers); r.pipe(res)
    })
    up.on('error', () => res.destroy())
    req.pipe(up)
  })
  fs.rmSync(dir, { recursive: true, force: true })
  await new Promise((ok) => tls.listen(0, '127.0.0.1', ok))
  const proxy = http.createServer((_, res) => { res.statusCode = 403; res.end('blocked') })
  proxy.on('connect', (_req, client, head) => {
    const s = net.connect(tls.address().port, '127.0.0.1', () => {
      client.write('HTTP/1.1 200 OK\r\n\r\n'); s.write(head); s.pipe(client); client.pipe(s)
    })
    s.on('error', () => client.destroy()); client.on('error', () => s.destroy())
  })
  await new Promise((ok) => proxy.listen(port, '127.0.0.1', ok))
  return { port: proxy.address().port, close: () => { proxy.close(); proxy.closeAllConnections(); tls.close(); tls.closeAllConnections() } }
}
if (process.argv[1]?.endsWith('proxy.mjs')) startProxy({ target: Number(process.argv[2] ?? 4173), port: Number(process.argv[3] ?? 4199) })
