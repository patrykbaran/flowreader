/** What the narrator and the translator share: the reader's own Google key, a monthly counter and readable errors. */

/** fatal: nothing will work until the user acts. bad: only this text. later: try again in a moment. */
export class GoogleError extends Error {
  readonly kind: 'fatal' | 'bad' | 'later'
  constructor(message: string, kind: 'fatal' | 'bad' | 'later') { super(message); this.kind = kind }
}

// --- key ---
// localStorage, not the database: a backup must never carry the key.
export const read = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
export const googleKey = () => read('lektor-klucz') ?? ''
export const setGoogleKey = (k: string) => { if (k) localStorage.setItem('lektor-klucz', k); else localStorage.removeItem('lektor-klucz') }

// --- monthly limit ---
/** Google counts months in Pacific time. */
export const month = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit' }).format(now)
export const size = (text: string) => [...text].length
export function meter(name: string) {
  const used = (now?: Date): number => {
    try { const m = JSON.parse(read(name) ?? 'null'); return m?.month === month(now) && Number.isFinite(m.n) ? m.n : 0 } catch { return 0 }
  }
  return { used, count: (n: number, now?: Date) => localStorage.setItem(name, JSON.stringify({ month: month(now), n: Math.max(0, used(now) + n) })) }
}

// --- requests ---
const reasons = (api: string): Record<string, string> => ({
  API_KEY_INVALID: 'Google nie zna tego klucza. Zmień go w Ustawieniach.',
  API_KEY_HTTP_REFERRER_BLOCKED: 'Klucz nie jest dopuszczony dla tej strony. Dodaj jej adres do klucza w Google Cloud.',
  API_KEY_SERVICE_BLOCKED: `Klucz nie ma dostępu do ${api}. Dodaj je do klucza w Google Cloud.`,
  SERVICE_DISABLED: `W projekcie Google nie jest włączone ${api}.`,
  BILLING_DISABLED: 'Projekt Google nie ma podpiętego konta rozliczeniowego.',
})
async function explain(r: Response, api: string): Promise<GoogleError> {
  const e = (await r.json().catch(() => null))?.error, reason = e?.details?.find((d: { reason?: string }) => d.reason)?.reason as string | undefined
  const known = reason && reasons(api)[reason]
  if (known) return new GoogleError(known, 'fatal')
  const busy = r.status === 429 || r.status >= 500 || /rate limit/i.test(String(e?.message))
  return new GoogleError(`Google: ${r.status} ${String(e?.message ?? '').slice(0, 160)}`.trim(), busy ? 'later' : r.status === 400 ? 'bad' : 'fatal')
}
/** Sends n characters of text and counts them, unless Google surely did not. */
export async function post(url: string, api: string, body: unknown, n: number, count: (n: number) => void): Promise<any> {
  count(n)
  let r: Response
  try {
    r = await fetch(url, {
      // The key travels in a header, so it never ends up in an address. Google checks the site address against the key, hence the referrer.
      method: 'POST', credentials: 'omit', cache: 'no-store', referrerPolicy: 'strict-origin', signal: AbortSignal.timeout(20_000), headers: { 'content-type': 'application/json', 'x-goog-api-key': googleKey() },
      body: JSON.stringify(body),
    })
  } catch (e) {
    // After a timeout Google may still have counted the text.
    if ((e as Error).name !== 'TimeoutError') count(-n)
    throw new GoogleError('Brak połączenia z Google.', 'later')
  }
  if (!r.ok) { count(-n); throw await explain(r, api) }
  try { return await r.json() } catch { throw new GoogleError('Połączenie zostało przerwane.', 'later') }
}
