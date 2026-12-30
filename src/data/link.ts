/**
 * The line between the phone and the television: a Firebase Realtime Database that belongs to the reader, spoken to
 * over plain HTTPS. Everything is encrypted before it leaves a device, so the database only ever holds noise.
 *
 *   pair/<id>    a few seconds of key exchange, found by the code on the television
 *   room/<id>    p/ from the phone, tv from the television, s/ books on their way, log/ reading time
 */
export type LinkKind = 'offline' | 'denied' | 'code' | 'silent'
export class LinkError extends Error {
  readonly kind: LinkKind
  constructor(message: string, kind: LinkKind) { super(message); this.kind = kind }
}
export interface Pair { url: string; secret: string }

export function cleanUrl(v: string) {
  const m = /^(?:https:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)?\.(?:firebasedatabase\.app|firebaseio\.com))\/?$/i.exec(v.trim())
  return m ? 'https://' + m[1].toLowerCase() : ''
}

// --- bytes ---
type Bytes = Uint8Array<ArrayBuffer>
const utf = (t: string) => new TextEncoder().encode(t) as Bytes
export function b64(b: Uint8Array) { let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s) }
export function unb64(t: string): Bytes { const s = atob(t), out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out }
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
const pipe = async (b: Bytes, through: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(through)).arrayBuffer())

// --- database ---
async function call(url: string, path: string, method: 'GET' | 'PUT' | 'DELETE', body?: string, keepalive = false, quiet = true): Promise<unknown> {
  let r: Response
  try {
    r = await fetch(`${url}/${path}.json${method === 'PUT' && quiet ? '?print=silent' : ''}`, { method, body, keepalive, credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(60_000) })
  } catch { throw new LinkError('Brak połączenia z bazą.', 'offline') }
  if (r.status === 401 || r.status === 403) throw new LinkError('Baza odmawia dostępu. Sprawdź jej reguły.', 'denied')
  if (r.status === 404) throw new LinkError('Nie ma bazy pod tym adresem.', 'denied')
  if (!r.ok) throw new LinkError(`Baza odpowiada błędem ${r.status}.`, 'offline')
  return r.status === 204 ? null : r.json()
}

/** Live changes under a path. Reconnects by itself: phones and televisions both drop connections while asleep. */
function stream(url: string, path: string, on: (path: string, data: unknown) => void, state: (up: boolean) => void = () => {}) {
  let es: EventSource | null = null, dead = false, timer = 0, wait = 1000, heard = 0
  const open = () => {
    if (dead) return
    clearTimeout(timer); es?.close(); heard = Date.now()
    const e = (es = new EventSource(`${url}/${path}.json`))
    const again = () => { if (es !== e) return; e.close(); state(false); clearTimeout(timer); timer = window.setTimeout(open, wait); wait = Math.min(wait * 2, 30_000) }
    e.addEventListener('put', (m) => { heard = Date.now(); wait = 1000; state(true); const d = JSON.parse(m.data) as { path: string; data: unknown }; on(d.path, d.data) })
    e.addEventListener('keep-alive', () => { heard = Date.now() })
    e.addEventListener('cancel', again); e.addEventListener('auth_revoked', again); e.addEventListener('error', again)
  }
  // Firebase says something at least every 30 seconds; longer silence means the connection died without a word.
  const dog = window.setInterval(() => { if (Date.now() - heard > 75_000) open() }, 15_000)
  const wake = () => { if (!document.hidden) { wait = 1000; open() } }
  document.addEventListener('visibilitychange', wake); addEventListener('online', wake)
  open()
  return () => { dead = true; es?.close(); clearTimeout(timer); clearInterval(dog); document.removeEventListener('visibilitychange', wake); removeEventListener('online', wake) }
}

// --- keys ---
async function hkdf(secret: Bytes, salt: Bytes, info: string | Bytes) {
  const k = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: typeof info === 'string' ? utf(info) : info }, k, 256))
}

/** One paired phone and television. Values are compressed, then sealed with AES-GCM together with their own path. */
export class Room {
  readonly url: string
  private id: string
  private key: CryptoKey
  /** Added to this device's clock to get the server's. Positions from two devices are compared by time. */
  private skew: number | null = null
  private constructor(url: string, id: string, key: CryptoKey) { this.url = url; this.id = id; this.key = key }
  static async open(p: Pair) {
    const s = unb64(p.secret), none = new Uint8Array(0)
    return new Room(p.url, hex(await hkdf(s, none, 'room')), await crypto.subtle.importKey('raw', await hkdf(s, none, 'key'), 'AES-GCM', false, ['encrypt', 'decrypt']))
  }
  private at(p: string) { return `room/${this.id}/${p}` }
  private async seal(p: string, v: unknown) {
    const iv = crypto.getRandomValues(new Uint8Array(12)), zipped = await pipe(utf(JSON.stringify(v)), new CompressionStream('gzip'))
    const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf(p) }, this.key, zipped)), out = new Uint8Array(12 + c.length)
    out.set(iv); out.set(c, 12)
    return b64(out)
  }
  private async unseal(p: string, v: unknown): Promise<unknown> {
    if (typeof v !== 'string') return null
    try {
      const b = unb64(v)
      const z = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: utf(p) }, this.key, b.slice(12)))
      return JSON.parse(new TextDecoder().decode(await pipe(z, new DecompressionStream('gzip'))))
    } catch { return null }
  }
  async put(p: string, v: unknown, keepalive = false) { const body = JSON.stringify(await this.seal(p, v)); await call(this.url, this.at(p), 'PUT', body, keepalive); return body.length }
  async get<T>(p: string) { return (await this.unseal(p, await call(this.url, this.at(p), 'GET'))) as T | null }
  /** All values directly under a path. */
  async all<T>(p: string) {
    const o = ((await call(this.url, this.at(p), 'GET')) ?? {}) as Record<string, unknown>, out: [string, T][] = []
    for (const [k, v] of Object.entries(o)) { const x = await this.unseal(`${p}/${k}`, v); if (x) out.push([k, x as T]) }
    return out
  }
  async del(p: string) { await call(this.url, this.at(p), 'DELETE') }
  /** `on` gets the name under the path ('' for the path itself), after every reconnection again with what is there. */
  watch(p: string, on: (name: string, v: unknown) => void | Promise<void>, state?: (up: boolean) => void) {
    let line: Promise<unknown> = Promise.resolve(), dead = false
    const stop = stream(this.url, this.at(p), (path, data) => {
      line = line.then(async () => {
        const name = path.slice(1)
        const items: [string, unknown][] = !name && data && typeof data === 'object' ? Object.entries(data) : [[name, data]]
        for (const [k, v] of items) { const x = await this.unseal(k ? `${p}/${k}` : p, v); if (!dead) await on(k, x) }
      }).catch((e) => console.warn(e))
    }, (up) => { if (!dead) state?.(up) })
    return () => { dead = true; stop() }
  }
  async offset() {
    if (this.skew === null) try { const a = Date.now(), t = await call(this.url, this.at('t'), 'PUT', '{".sv":"timestamp"}', false, false); this.skew = typeof t === 'number' ? t - (a + Date.now()) / 2 : 0 } catch { return 0 }
    return this.skew
  }
}

// --- pairing ---
/**
 * The code only proves that both devices are in the same hands; the lasting secret comes from a key exchange. Eight
 * digits are enough because the code lives ten minutes and every guess costs a slow hash and a question to the database.
 */
async function stretch(code: string) {
  const k = await crypto.subtle.importKey('raw', utf(code), 'PBKDF2', false, ['deriveBits'])
  const b = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-512', salt: utf('flowreader-tv'), iterations: 200_000 }, k, 512))
  return { path: 'pair/' + hex(b.slice(0, 32)), salt: b.slice(32) }
}
const keys = () => crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']) as Promise<CryptoKeyPair>
const raw = async (k: CryptoKey) => new Uint8Array(await crypto.subtle.exportKey('raw', k))
async function agree(own: CryptoKey, other: Bytes, salt: Bytes, tv: Bytes, phone: Bytes) {
  const pub = await crypto.subtle.importKey('raw', other, { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, own, 256)), info = new Uint8Array(tv.length + phone.length)
  info.set(tv); info.set(phone, tv.length)
  const secret = await hkdf(shared, salt, info)
  return { secret: b64(secret), proof: b64(await hkdf(secret, salt, 'proof')) }
}

/** Television: publishes an invitation and waits for a phone that knows the code. */
export async function invite(url: string, done: (p: Pair) => void) {
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1e8).padStart(8, '0')
  const [{ path, salt }, own] = await Promise.all([stretch(code), keys()]), tv = await raw(own.publicKey)
  await call(url, path + '/tv', 'PUT', JSON.stringify(b64(tv)))
  let used = false
  const end = stream(url, path + '/phone', (_p, d) => {
    const m = d as { k?: string; m?: string } | null
    if (used || typeof m?.k !== 'string') return
    void (async () => {
      const phone = unb64(m.k!), a = await agree(own.privateKey, phone, salt, tv, phone)
      if (used || a.proof !== m.m) return
      used = true; stop(); done({ url, secret: a.secret })
    })().catch(() => { /* not a phone */ })
  })
  const stop = () => { end(); void call(url, path, 'DELETE').catch(() => {}) }
  return { code, stop }
}
/** Phone: answers the invitation. The television confirms by appearing in the room. */
export async function join(url: string, code: string): Promise<Pair> {
  const { path, salt } = await stretch(code), k = await call(url, path + '/tv', 'GET')
  if (typeof k !== 'string') throw new LinkError('Żaden telewizor nie pokazuje tego kodu. Sprawdź cyfry.', 'code')
  const own = await keys(), tv = unb64(k), phone = await raw(own.publicKey), a = await agree(own.privateKey, tv, salt, tv, phone)
  await call(url, path + '/phone', 'PUT', JSON.stringify({ k: b64(phone), m: a.proof }))
  const p = { url, secret: a.secret }, room = await Room.open(p)
  for (let i = 0; i < 20; i++) { if (await room.get('tv')) return p; await new Promise((r) => setTimeout(r, 500)) }
  throw new LinkError('Telewizor nie odpowiedział. Spróbuj z nowym kodem.', 'silent')
}

// --- messages ---
export type Playing = 'auto' | 'rsvp'
/** What the television says about itself. Times are the server's. */
export interface TvState {
  /** Last command it carried out. */
  n: number
  on: boolean
  book: string | null
  have: string[]
  /** A book the phone has to send again. */
  need: string | null
  loading: number | null
  playing: boolean
  ended: boolean
  mode: Playing
  wpm: Record<Playing, number>
  scale: number
  pos: import('../core/types').SavedPosition | null
}
export type Command = { do: 'play' | 'pause' | 'back' | 'next' | 'hello' } | { do: 'tempo'; v: number } | { do: 'mode'; v: Playing } | { do: 'size'; v: number }
/** `n` grows with every command; `at` is the server's time. */
export type Sent = Command & { n: number; at: number }
export interface Handover { at: number; book: import('../core/types').Book; parts: number; pos: import('../core/types').SavedPosition; mode: Playing; wpm: Record<Playing, number> }
export interface Part { sections?: import('../core/types').StoredSection[]; images?: { path: string; type: string; data: string }[] }
