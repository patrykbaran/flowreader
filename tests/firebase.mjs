// Test-only stand-in for a Firebase Realtime Database: the REST and streaming calls FlowReader uses, with the same rules.
const RULE = /^\/(pair|room)\/[0-9a-f]{64}(\/|$)/
export function firebase() {
  let root = {}
  const streams = new Set(), log = []
  const split = (p) => p.split('/').filter(Boolean)
  const get = (p) => split(p).reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), root) ?? null
  const set = (p, v) => {
    const ks = split(p), last = ks.pop(), way = [root]
    for (const k of ks) { const o = way[way.length - 1]; if (typeof o[k] !== 'object' || !o[k]) o[k] = {}; way.push(o[k]) }
    if (v === null) { delete way[way.length - 1][last]; for (let i = way.length - 1; i > 0; i--) if (!Object.keys(way[i]).length) delete way[i - 1][ks[i - 1]] } else way[way.length - 1][last] = v
    for (const s of streams) {
      if ((p + '/').startsWith(s.path + '/')) s.send(p.slice(s.path.length) || '/', v)
      else if ((s.path + '/').startsWith(p + '/')) s.send('/', get(s.path))
    }
  }
  return {
    log, dump: () => JSON.stringify(root),
    handle(req, res) {
      const u = new URL(req.url, 'https://x'), p = u.pathname.replace(/\.json$/, '')
      res.setHeader('access-control-allow-origin', req.headers.origin ?? '*')
      if (req.method === 'OPTIONS') { res.setHeader('access-control-allow-methods', 'GET,PUT,DELETE'); res.setHeader('access-control-allow-headers', 'content-type'); res.end(); return }
      log.push(req.method + ' ' + p)
      if (!RULE.test(p)) { res.statusCode = 401; res.end('{"error":"Permission denied"}'); return }
      if (req.method === 'GET' && req.headers.accept === 'text/event-stream') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
        const s = { path: p, res, send: (path, data) => res.write(`event: put\ndata: ${JSON.stringify({ path, data })}\n\n`) }
        s.send('/', get(p)); streams.add(s); res.on('close', () => streams.delete(s))
        return
      }
      if (req.method === 'GET') { res.end(JSON.stringify(get(p))); return }
      let body = ''
      req.setEncoding('utf8'); req.on('data', (d) => { body += d }); req.on('end', () => {
        let v = req.method === 'DELETE' ? null : JSON.parse(body)
        if (v?.['.sv'] === 'timestamp') v = Date.now()
        set(p, v)
        if (u.searchParams.get('print') === 'silent') { res.statusCode = 204; res.end() } else res.end(JSON.stringify(v))
      })
    },
  }
}
