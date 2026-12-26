import { add, LIMIT, size, used } from './meter.ts'
import { RATE, toPcm, trim } from './wav.ts'

export interface Voice { language: string; name: string }
/** fatal: nothing will work until the user acts. bad: only this sentence. later: try again in a moment. */
export class SpeechError extends Error {
  constructor(message: string, readonly kind: 'fatal' | 'bad' | 'later') { super(message) }
}

const URL_ = 'https://texttospeech.googleapis.com/v1/text:synthesize'
/** 60 ms of Ogg Opus, only to learn whether this browser can decode it. Opus sounds better than Google's 32 kbps MP3 at the same size. */
const PROBE = 'T2dnUwACAAAAAAAAAABruUKeAAAAAPD6bosBE09wdXNIZWFkAQE4AcBdAAAAAABPZ2dTAAAAAAAAAAAAAGu5Qp4BAAAARgoISQE8T3B1c1RhZ3MMAAAATGF2ZjYzLjEuMTAxAQAAABwAAABlbmNvZGVyPUxhdmM2My4xLjEwMSBsaWJvcHVzT2dnUwAEeAwAAAAAAABruUKeAgAAAEBS2+MEQi82IWiCAbdsRyTqAjbStK5URaiGK+RQNUd8mONUm8aAwVOPgfFG+Y0n2+pxjco0HM0T8cccxIrXvq7PRmSQKPKuwq4JT2ijP/esmIUDV05V2sJIMYeB+bNh+gk3z0+ZwHRyCp5LGLQPtxC9f8ySdHvWSYPGaJujElOqSE6STvAgv4I34tpPLRFwKv20Z908CgY4IKCUcju9LYv16AP2L+91sM9VPgHCAipyaAZNpoExSNLAZ6Jwhy3ORWLsHXW63J9YlCAJ90VBXNq0'

const bytes = (b64: string) => { const s = atob(b64), out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out }
const decode = async (b: Uint8Array) => (await new OfflineAudioContext(1, 1, RATE).decodeAudioData(b.buffer as ArrayBuffer)).getChannelData(0)
let format: Promise<'OGG_OPUS' | 'MP3'> | null = null
export const encoding = () => format ??= decode(bytes(PROBE)).then((a) => (a.length > 500 ? 'OGG_OPUS' : 'MP3') as 'OGG_OPUS' | 'MP3', () => 'MP3' as const)

const reasons: Record<string, string> = {
  API_KEY_INVALID: 'Google nie zna tego klucza. Usuń go i wklej ponownie.',
  API_KEY_HTTP_REFERRER_BLOCKED: 'Klucz nie jest dopuszczony dla tej strony. W Google Cloud dodaj do niego adres tej strony.',
  API_KEY_SERVICE_BLOCKED: 'Klucz nie ma dostępu do Cloud Text-to-Speech API.',
  SERVICE_DISABLED: 'W projekcie Google nie jest włączone Cloud Text-to-Speech API.',
  BILLING_DISABLED: 'Projekt Google nie ma podpiętego konta rozliczeniowego.',
}

async function explain(r: Response): Promise<SpeechError> {
  const e = (await r.json().catch(() => null))?.error, reason = e?.details?.find((d: { reason?: string }) => d.reason)?.reason as string | undefined
  if (reason && reasons[reason]) return new SpeechError(reasons[reason], 'fatal')
  const message = `Google: ${r.status} ${String(e?.message ?? '').slice(0, 160)}`.trim()
  return new SpeechError(message, r.status === 429 || r.status >= 500 ? 'later' : r.status === 400 ? 'bad' : 'fatal')
}

/** One sentence as sound. The key travels in a header, so it never ends up in an address. */
export async function speak(text: string, voice: Voice, key: string, signal: AbortSignal): Promise<{ pcm: Int16Array; bytes: number }> {
  const n = size(text), audioEncoding = await encoding()
  if (used() + n > LIMIT) throw new SpeechError('Darmowy limit na ten miesiąc jest prawie wyczerpany. Lektor wróci pierwszego dnia miesiąca.', 'fatal')
  add(n)
  let r: Response
  try {
    r = await fetch(URL_, {
      method: 'POST', signal, credentials: 'omit', cache: 'no-store', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ input: { text }, voice: { languageCode: voice.language, name: `${voice.language}-Chirp3-HD-${voice.name}` }, audioConfig: { audioEncoding, sampleRateHertz: RATE } }),
    })
  } catch (e) {
    // An aborted request may already have been counted by Google, a failed connection has not.
    if (!signal.aborted) add(-n)
    throw signal.aborted ? e : new SpeechError('Brak połączenia z Google.', 'later')
  }
  if (!r.ok) { add(-n); throw await explain(r) }
  let b: Uint8Array
  try { b = bytes((await r.json()).audioContent) } catch (e) { throw signal.aborted ? e : new SpeechError('Połączenie zostało przerwane.', 'later') }
  const size_ = b.byteLength
  const pcm = await decode(b).then((a) => toPcm(trim(a)), () => { throw new SpeechError('Nie udało się odczytać dźwięku.', 'bad') })
  return { pcm, bytes: size_ }
}
