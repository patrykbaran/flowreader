import { db } from '../core/db'
import { spoken } from '../reader/spoken'
import { RATE, toPcm, trim } from '../reader/wav'

/**
 * The narrator's only link to the outside: a sentence goes to Google Cloud Text-to-Speech under the reader's own key
 * and comes back as sound. Every sentence is kept on the phone, so hearing it again costs nothing and works offline.
 */
export interface Voice { language: string; name: string }
/** fatal: nothing will work until the user acts. bad: only this sentence. later: try again in a moment. */
export class SpeechError extends Error {
  readonly kind: 'fatal' | 'bad' | 'later'
  constructor(message: string, kind: 'fatal' | 'bad' | 'later') { super(message); this.kind = kind }
}

const ENDPOINT = 'https://texttospeech.googleapis.com/v1/text:synthesize'
/** 60 ms of Ogg Opus, only to learn whether this browser can decode it. Opus sounds better than Google's 32 kbps MP3 at the same size. */
const PROBE = 'T2dnUwACAAAAAAAAAABruUKeAAAAAPD6bosBE09wdXNIZWFkAQE4AcBdAAAAAABPZ2dTAAAAAAAAAAAAAGu5Qp4BAAAARgoISQE8T3B1c1RhZ3MMAAAATGF2ZjYzLjEuMTAxAQAAABwAAABlbmNvZGVyPUxhdmM2My4xLjEwMSBsaWJvcHVzT2dnUwAEeAwAAAAAAABruUKeAgAAAEBS2+MEQi82IWiCAbdsRyTqAjbStK5URaiGK+RQNUd8mONUm8aAwVOPgfFG+Y0n2+pxjco0HM0T8cccxIrXvq7PRmSQKPKuwq4JT2ijP/esmIUDV05V2sJIMYeB+bNh+gk3z0+ZwHRyCp5LGLQPtxC9f8ySdHvWSYPGaJujElOqSE6STvAgv4I34tpPLRFwKv20Z908CgY4IKCUcju9LYv16AP2L+91sM9VPgHCAipyaAZNpoExSNLAZ6Jwhy3ORWLsHXW63J9YlCAJ90VBXNq0'

/** The same thirty voices exist in every language. */
export const men = 'Algieba Achird Algenib Alnilam Charon Enceladus Fenrir Iapetus Orus Puck Rasalgethi Sadachbia Sadaltager Schedar Umbriel Zubenelgenubi'.split(' ')
export const women = 'Achernar Aoede Autonoe Callirrhoe Despina Erinome Gacrux Kore Laomedeia Leda Pulcherrima Sulafat Vindemiatrix Zephyr'.split(' ')

// --- key ---
// localStorage, not the database: a backup must never carry the key.
const read = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
export const speechKey = () => read('lektor-klucz') ?? ''
export const setSpeechKey = (k: string) => { if (k) localStorage.setItem('lektor-klucz', k); else localStorage.removeItem('lektor-klucz') }

// --- monthly limit ---
/** Google gives the first million characters of each month for free. The voice stops well before that, so it can never cost anything by surprise. */
export const LIMIT = 900_000
/** Characters in an hour of speech at normal speed, measured on Polish prose. */
export const PER_HOUR = 61_000
/** Google counts months in Pacific time. */
export const month = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit' }).format(now)
export const size = (text: string) => [...text].length
export function used(now?: Date): number {
  try { const m = JSON.parse(read('lektor-licznik') ?? 'null'); return m?.month === month(now) && Number.isFinite(m.n) ? m.n : 0 } catch { return 0 }
}
export function count(n: number, now?: Date) { localStorage.setItem('lektor-licznik', JSON.stringify({ month: month(now), n: Math.max(0, used(now) + n) })) }

// --- recordings kept on the phone ---
/** About 300 MB, or ten hours. The oldest go first. */
const KEEP = 10_000
type Id = [string, string, number, number, number]
let puts = 0
async function keep(id: Id, data: Uint8Array, old: Id | null) {
  try {
    const d = await db()
    await d.put('speech', { id, at: Date.now(), size: data.length, data: data.slice().buffer as ArrayBuffer })
    if (old) await d.delete('speech', old)
    if (puts++ % 50) return
    const tx = d.transaction('speech', 'readwrite')
    let extra = (await tx.store.count()) - KEEP
    for (let c = extra > 0 ? await tx.store.index('age').openKeyCursor() : null; c && extra-- > 0; c = await c.continue()) void tx.store.delete(c.primaryKey)
    await tx.done
  } catch { /* no room: the sentence is heard now and fetched again next time */ }
}
export async function recordings(): Promise<number> {
  let n = 0
  for (let c = await (await db()).transaction('speech').store.index('age').openKeyCursor(); c; c = await c.continue()) n += (c.key as [number, number])[1]
  return n
}
export const clearRecordings = async () => (await db()).clear('speech')

// --- sound ---
const bytes = (b64: string) => { const s = atob(b64), out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out }
// Decoding takes the buffer away, hence the copy.
const decode = async (b: Uint8Array) => (await new OfflineAudioContext(1, 1, RATE).decodeAudioData(b.slice().buffer as ArrayBuffer)).getChannelData(0)
let format: Promise<'OGG_OPUS' | 'MP3'> | null = null
const encoding = () => (format ??= decode(bytes(PROBE)).then((a) => (a.length > 500 ? 'OGG_OPUS' : 'MP3'), () => 'MP3'))

const reasons: Record<string, string> = {
  API_KEY_INVALID: 'Google nie zna tego klucza. Zmień go w Ustawieniach, w sekcji Lektor.',
  API_KEY_HTTP_REFERRER_BLOCKED: 'Klucz nie jest dopuszczony dla tej strony. Dodaj jej adres do klucza w Google Cloud.',
  API_KEY_SERVICE_BLOCKED: 'Klucz nie ma dostępu do Cloud Text-to-Speech API.',
  SERVICE_DISABLED: 'W projekcie Google nie jest włączone Cloud Text-to-Speech API.',
  BILLING_DISABLED: 'Projekt Google nie ma podpiętego konta rozliczeniowego.',
}
async function explain(r: Response): Promise<SpeechError> {
  const e = (await r.json().catch(() => null))?.error, reason = e?.details?.find((d: { reason?: string }) => d.reason)?.reason as string | undefined
  if (reason && reasons[reason]) return new SpeechError(reasons[reason], 'fatal')
  return new SpeechError(`Google: ${r.status} ${String(e?.message ?? '').slice(0, 160)}`.trim(), r.status === 429 || r.status >= 500 ? 'later' : r.status === 400 ? 'bad' : 'fatal')
}

async function request(text: string, voice: Voice): Promise<Uint8Array> {
  const key = speechKey(), n = size(text), audioEncoding = await encoding()
  if (!key) throw new SpeechError('Lektor potrzebuje klucza Google.', 'fatal')
  if (used() + n > LIMIT) throw new SpeechError('Darmowy limit na ten miesiąc jest prawie wyczerpany. Nowe fragmenty wrócą pierwszego dnia miesiąca.', 'fatal')
  count(n)
  let r: Response
  try {
    r = await fetch(ENDPOINT, {
      // The key travels in a header, so it never ends up in an address. Google checks the site address against the key, hence the referrer.
      method: 'POST', credentials: 'omit', cache: 'no-store', referrerPolicy: 'strict-origin', signal: AbortSignal.timeout(20_000), headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ input: { text }, voice: { languageCode: voice.language, name: `${voice.language}-Chirp3-HD-${voice.name}` }, audioConfig: { audioEncoding, sampleRateHertz: RATE } }),
    })
  } catch (e) {
    // After a timeout Google may still have counted the text.
    if ((e as Error).name !== 'TimeoutError') count(-n)
    throw new SpeechError('Brak połączenia z Google.', 'later')
  }
  if (!r.ok) { count(-n); throw await explain(r) }
  try { return bytes((await r.json()).audioContent) } catch { throw new SpeechError('Połączenie zostało przerwane.', 'later') }
}

const running = new Map<string, Promise<Uint8Array>>()
/** One sentence as sound. A request that is no longer needed still finishes, because it is already paid for and will be kept. */
export async function speak(bookId: string, p: { s: number; o: number; end: number; text: string }, voice: Voice): Promise<Int16Array> {
  const text = spoken(p.text), name = `${voice.language}-${voice.name}`, place = [p.s, p.o, p.end] as const
  // Recordings made before 1.2.2 may say "minus" for a dash. Only those sentences get a new name and are fetched again.
  const old: Id | null = text === p.text ? null : [bookId, name, ...place], id: Id = [bookId, old ? name + '~' : name, ...place], k = id.join('|')
  const pcm = async (b: Uint8Array) => toPcm(trim(await decode(b)))
  const kept = await (await db()).get('speech', id).catch(() => undefined)
  if (kept) try { return await pcm(new Uint8Array(kept.data)) } catch { /* damaged: fetched again */ }
  let job = running.get(k)
  if (!job) {
    job = request(text, voice).then((b) => { void keep(id, b, old); return b }).finally(() => running.delete(k))
    running.set(k, job)
  }
  const b = await job
  try { return await pcm(b) } catch { throw new SpeechError('Nie udało się odczytać dźwięku.', 'bad') }
}
