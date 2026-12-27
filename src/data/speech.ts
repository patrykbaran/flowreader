import { db } from '../core/db'
import { RATE, toPcm, trim } from '../reader/wav'
import { GoogleError, googleKey, meter, post, size } from './google'

/**
 * The narrator's only link to the outside: a sentence goes to Google Cloud Text-to-Speech under the reader's own key
 * and comes back as sound. Every sentence is kept on the phone, so hearing it again costs nothing and works offline.
 */
/** `of` marks speech made from a translation, whose offsets count in the translated text. */
export interface Voice { language: string; name: string; of?: string }
const ENDPOINT = 'https://texttospeech.googleapis.com/v1/text:synthesize'
/** 60 ms of Ogg Opus, only to learn whether this browser can decode it. Opus sounds better than Google's 32 kbps MP3 at the same size. */
const PROBE = 'T2dnUwACAAAAAAAAAABruUKeAAAAAPD6bosBE09wdXNIZWFkAQE4AcBdAAAAAABPZ2dTAAAAAAAAAAAAAGu5Qp4BAAAARgoISQE8T3B1c1RhZ3MMAAAATGF2ZjYzLjEuMTAxAQAAABwAAABlbmNvZGVyPUxhdmM2My4xLjEwMSBsaWJvcHVzT2dnUwAEeAwAAAAAAABruUKeAgAAAEBS2+MEQi82IWiCAbdsRyTqAjbStK5URaiGK+RQNUd8mONUm8aAwVOPgfFG+Y0n2+pxjco0HM0T8cccxIrXvq7PRmSQKPKuwq4JT2ijP/esmIUDV05V2sJIMYeB+bNh+gk3z0+ZwHRyCp5LGLQPtxC9f8ySdHvWSYPGaJujElOqSE6STvAgv4I34tpPLRFwKv20Z908CgY4IKCUcju9LYv16AP2L+91sM9VPgHCAipyaAZNpoExSNLAZ6Jwhy3ORWLsHXW63J9YlCAJ90VBXNq0'

/** The same thirty voices exist in every language. */
export const men = 'Algieba Achird Algenib Alnilam Charon Enceladus Fenrir Iapetus Orus Puck Rasalgethi Sadachbia Sadaltager Schedar Umbriel Zubenelgenubi'.split(' ')
export const women = 'Achernar Aoede Autonoe Callirrhoe Despina Erinome Gacrux Kore Laomedeia Leda Pulcherrima Sulafat Vindemiatrix Zephyr'.split(' ')

// --- monthly limit ---
/** Google gives the first million characters of each month for free. The voice stops well before that, so it can never cost anything by surprise. */
export const LIMIT = 900_000
/** Characters in an hour of speech at normal speed, measured on Polish prose. */
export const PER_HOUR = 61_000
const counter = meter('lektor-licznik')
export const used = counter.used, count = counter.count

// --- recordings kept on the phone ---
/** About 300 MB, or ten hours. The oldest go first. */
const KEEP = 10_000
type Id = [string, string, number, number, number]
let puts = 0
async function keep(id: Id, data: Uint8Array) {
  try {
    const d = await db()
    await d.put('speech', { id, at: Date.now(), size: data.length, data: data.slice().buffer as ArrayBuffer })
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

async function request(text: string, voice: Voice): Promise<Uint8Array> {
  const n = size(text), audioEncoding = await encoding()
  if (!googleKey()) throw new GoogleError('Lektor potrzebuje klucza Google.', 'fatal')
  if (used() + n > LIMIT) throw new GoogleError('Darmowy limit na ten miesiąc jest prawie wyczerpany. Nowe fragmenty wrócą pierwszego dnia miesiąca.', 'fatal')
  const r = await post(ENDPOINT, 'Cloud Text-to-Speech API', { input: { text }, voice: { languageCode: voice.language, name: `${voice.language}-Chirp3-HD-${voice.name}` }, audioConfig: { audioEncoding, sampleRateHertz: RATE } }, n, count)
  try { return bytes(r.audioContent) } catch { throw new GoogleError('Połączenie zostało przerwane.', 'later') }
}

const running = new Map<string, Promise<Uint8Array>>()
/** One sentence as sound. A request that is no longer needed still finishes, because it is already paid for and will be kept. */
export async function speak(bookId: string, p: { s: number; o: number; end: number; text: string }, voice: Voice): Promise<Int16Array> {
  const id: Id = [bookId, `${voice.of ?? ''}${voice.language}-${voice.name}`, p.s, p.o, p.end], k = id.join('|')
  const pcm = async (b: Uint8Array) => toPcm(trim(await decode(b)))
  const old = await (await db()).get('speech', id).catch(() => undefined)
  if (old) try { return await pcm(new Uint8Array(old.data)) } catch { /* damaged: fetched again */ }
  let job = running.get(k)
  if (!job) {
    job = request(p.text, voice).then((b) => { void keep(id, b); return b }).finally(() => running.delete(k))
    running.set(k, job)
  }
  const b = await job
  try { return await pcm(b) } catch { throw new GoogleError('Nie udało się odczytać dźwięku.', 'bad') }
}
