/** Google gives the first million characters of each month for free. The voice stops well before that, so it can never cost anything by surprise. */
export const LIMIT = 900_000
const KEY = 'lektor-licznik'

/** Google counts months in Pacific time. */
export const month = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit' }).format(now)
export const size = (text: string) => [...text].length

export function used(now?: Date): number {
  try { const m = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return m?.month === month(now) && Number.isFinite(m.n) ? m.n : 0 } catch { return 0 }
}
export function add(n: number, now?: Date) { localStorage.setItem(KEY, JSON.stringify({ month: month(now), n: Math.max(0, used(now) + n) })) }
