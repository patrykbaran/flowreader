import type { Mode, Session } from '../core/types'

export const dayKey = (t: number | Date) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())
/** Monday of the week that contains d. */
export const weekStart = (d: Date) => { const m = midnight(d); m.setDate(m.getDate() - ((m.getDay() + 6) % 7)); return m }

export interface Totals { ms: number; words: number; sessions: number }
export interface Stats {
  today: number
  week: { date: Date; ms: number }[]
  weekMs: number
  days: Map<string, number>
  total: Totals
  modes: Record<Mode, Totals>
  streak: number
}
export function computeStats(ss: Session[], now = new Date()): Stats {
  const zero = (): Totals => ({ ms: 0, words: 0, sessions: 0 })
  const days = new Map<string, number>(), total = zero(), modes = { classic: zero(), auto: zero(), rsvp: zero(), voice: zero() }
  for (const s of ss) {
    const k = dayKey(s.start)
    days.set(k, (days.get(k) ?? 0) + s.active)
    for (const t of [total, modes[s.mode]]) { t.ms += s.active; t.words += s.words; t.sessions++ }
  }
  const mon = weekStart(now)
  const week = Array.from({ length: 7 }, (_, i) => { const date = new Date(mon); date.setDate(mon.getDate() + i); return { date, ms: days.get(dayKey(date)) ?? 0 } })
  let streak = 0
  const d = midnight(now)
  // Today does not break the streak until it is over.
  if ((days.get(dayKey(d)) ?? 0) < 60_000) d.setDate(d.getDate() - 1)
  while ((days.get(dayKey(d)) ?? 0) >= 60_000) { streak++; d.setDate(d.getDate() - 1) }
  return { today: days.get(dayKey(now)) ?? 0, week, weekMs: week.reduce((a, x) => a + x.ms, 0), days, total, modes, streak }
}
export const wpmOf = (t: { ms: number; words: number }) => (t.ms > 30_000 && t.words > 30 ? Math.round(t.words / (t.ms / 60_000)) : null)
