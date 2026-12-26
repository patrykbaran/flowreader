import { useMemo, useState, type CSSProperties } from 'react'
import { db, setApp } from '../core/db'
import type { AppSettings, Mode } from '../core/types'
import { computeStats, dayKey, weekStart, wpmOf } from '../data/stats'
import { duration, plural, useLive } from '../ui/hooks'
import { Group, Row, Sheet, SliderRow } from '../ui/kit'

const modes: [Mode, string][] = [['classic', 'Klasyczny'], ['auto', 'Autoscroll'], ['rsvp', 'RSVP'], ['voice', 'Lektor']]
const DAYS = ['pn', 'wt', 'śr', 'cz', 'pt', 'sb', 'nd']
const day = (d: number | Date) => new Date(d).toLocaleDateString('pl', { weekday: 'long', day: 'numeric', month: 'long' })

export function Activity({ app }: { app: AppSettings }) {
  const sessions = useLive(async () => (await db()).getAll('sessions'), ['sessions'])
  const books = useLive(async () => (await db()).getAll('books'), ['books'])
  const [sheet, setSheet] = useState<'goals' | 'history' | null>(null)
  const [sel, setSel] = useState<number | null>(null)
  const [month, setMonth] = useState(0)
  const st = useMemo(() => computeStats(sessions ?? []), [sessions])
  if (!sessions || !books) return <main className="screen" />
  const goal = app.dailyMinutes * 60_000, todayIdx = (new Date().getDay() + 6) % 7
  const shown = sel ?? todayIdx, max = Math.max(goal, ...st.week.map((d) => d.ms), 1)
  const first = new Date(); first.setDate(1); first.setMonth(first.getMonth() + month)
  const cells = Array.from({ length: 42 }, (_, i) => { const d = weekStart(first); d.setDate(d.getDate() + i); return d }).filter((_, i, a) => a[Math.floor(i / 7) * 7].getTime() <= new Date(first.getFullYear(), first.getMonth() + 1, 0).getTime())
  const finished = books.filter((b) => b.status === 'finished').length
  const rsvpWords = st.modes.rsvp.words, est = st.modes.auto.words + st.modes.classic.words
  // Listening has the narrator's pace, not the reader's.
  const own = { ms: st.total.ms - st.modes.voice.ms, words: st.total.words - st.modes.voice.words }

  return (
    <main className="screen">
      <header className="top"><h1>Aktywność</h1></header>
      <section className="today">
        <h2>{sel === null || sel === todayIdx ? 'Dzisiaj' : <span className="cap">{day(st.week[shown].date)}</span>}</h2>
        <p className="big">{duration(st.week[shown].ms)}</p>
        <p className="muted">{st.week[shown].ms >= goal ? 'Dzienny cel osiągnięty' : `Cel: ${app.dailyMinutes} min dziennie`}{st.streak > 1 && ` · ${plural(st.streak, 'dzień', 'dni', 'dni')} z rzędu`}</p>
        <div className="week" role="group" aria-label="Czas czytania w tym tygodniu">
          <i className="goal" style={{ bottom: `calc(24px + (100% - 24px) * ${goal / max})` }} />
          {st.week.map((d, i) => <button key={i} aria-pressed={i === shown} aria-label={`${day(d.date)}: ${duration(d.ms)}`} disabled={i > todayIdx} onClick={() => setSel(i === todayIdx ? null : i)}><span><i style={{ height: `${(d.ms / max) * 100}%` } as CSSProperties} /></span><small>{DAYS[i]}</small></button>)}
        </div>
      </section>
      <Group>
        <Row title="Ten tydzień" value={`${duration(st.weekMs)} z ${duration(app.weeklyMinutes * 60_000)}`} />
        <Row title="Cele" chevron onClick={() => setSheet('goals')} />
        <Row title="Historia czytania" chevron onClick={() => setSheet('history')} />
      </Group>
      <section className="group cal">
        <h3><span className="cap">{first.toLocaleDateString('pl', { month: 'long', year: 'numeric' })}</span><span><button aria-label="Poprzedni miesiąc" onClick={() => setMonth(month - 1)}>‹</button><button aria-label="Następny miesiąc" disabled={month >= 0} onClick={() => setMonth(month + 1)}>›</button></span></h3>
        <div className="cal-g">{DAYS.map((d) => <small key={d}>{d}</small>)}{cells.map((d) => {
          const ms = st.days.get(dayKey(d)) ?? 0, out = d.getMonth() !== first.getMonth()
          return <span key={d.getTime()} className={out ? 'out' : ''} title={`${day(d)}: ${duration(ms)}`} aria-label={`${day(d)}: ${duration(ms)}`} style={{ '--v': ms ? 0.12 + 0.6 * Math.min(1, ms / goal) : 0 } as CSSProperties} data-hit={ms >= goal || undefined}>{d.getDate()}</span>
        })}</div>
      </section>
      <Group title="Łącznie">
        <Row title="Czas czytania" value={duration(st.total.ms)} />
        <Row title="Ukończone książki" value={finished} />
        <Row title="Średnie tempo" value={wpmOf(own) ? `${wpmOf(own)} słów/min` : 'Za mało danych'} />
        <Row title="Słowa w RSVP" value={Math.round(rsvpWords).toLocaleString('pl')} />
        <Row title="Słowa w trybie klasycznym i autoscrollu" value={est ? `około ${Math.round(est).toLocaleString('pl')}` : '0'} />
      </Group>
      <Group title="Tryby">{modes.map(([m, t]) => <Row key={m} title={t} sub={wpmOf(st.modes[m]) ? `średnio ${wpmOf(st.modes[m])} słów/min` : undefined} value={duration(st.modes[m].ms)} />)}</Group>
      {sheet === 'goals' && <Sheet title="Cele" onClose={() => setSheet(null)}><Group>
        <SliderRow title="Dziennie" text={duration(app.dailyMinutes * 60_000)} value={app.dailyMinutes} min={5} max={180} step={5} label="" onChange={(v) => void setApp({ dailyMinutes: v })} />
        <SliderRow title="Tygodniowo" text={duration(app.weeklyMinutes * 60_000)} value={app.weeklyMinutes} min={15} max={1200} step={15} label="" onChange={(v) => void setApp({ weeklyMinutes: v })} />
      </Group></Sheet>}
      {sheet === 'history' && <History onClose={() => setSheet(null)} sessions={sessions} />}
    </main>
  )
}

function History({ sessions, onClose }: { sessions: import('../core/types').Session[]; onClose: () => void }) {
  const [limit, setLimit] = useState(40)
  const [open, setOpen] = useState<string | null>(null)
  const list = [...sessions].sort((a, b) => b.start - a.start)
  const days = new Map<string, typeof list>()
  for (const s of list.slice(0, limit)) { const k = dayKey(s.start); days.set(k, [...(days.get(k) ?? []), s]) }
  return (
    <Sheet title="Historia czytania" onClose={onClose} tall>
      {!list.length && <p className="none">Sesje pojawią się tu po pierwszym czytaniu.</p>}
      {[...days].map(([k, ss]) => <Group key={k} title={day(ss[0].start)}>{ss.map((s) => <div key={s.id}>
        <Row title={s.title} sub={`${new Date(s.start).toLocaleTimeString('pl', { hour: '2-digit', minute: '2-digit' })} · ${modes.find(([m]) => m === s.mode)![1]}${wpmOf({ ms: s.active, words: s.words }) ? ` · ${wpmOf({ ms: s.active, words: s.words })} słów/min` : ''}`} value={duration(s.active)} onClick={s.tempo.length > 1 ? () => setOpen(open === s.id ? null : s.id) : undefined} chevron={s.tempo.length > 1} />
        {open === s.id && <Tempo s={s} />}</div>)}</Group>)}
      {list.length > limit && <button className="link" onClick={() => setLimit(limit + 80)}>Pokaż więcej</button>}
    </Sheet>
  )
}
/** How the chosen tempo changed within one session, as a step line. */
function Tempo({ s }: { s: import('../core/types').Session }) {
  const end = Math.max(s.active / 1000, s.tempo.at(-1)![0] + 1)
  const v = s.tempo.map((t) => t[1]), lo = Math.min(...v), hi = Math.max(...v), W = 300, H = 56
  const x = (t: number) => (t / end) * W, y = (w: number) => H - 4 - ((w - lo) / Math.max(1, hi - lo)) * (H - 8)
  const d = s.tempo.map(([t, w], i) => (i ? `H${x(t).toFixed(1)}V${y(w).toFixed(1)}` : `M0 ${y(w).toFixed(1)}`)).join('') + `H${W}`
  return <figure className="tempo"><svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Tempo od ${v[0]} do ${v.at(-1)} słów na minutę`}><path d={d} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg><figcaption><span>początek {v[0]}</span><span>najwyżej {hi}</span><span>koniec {v.at(-1)}</span></figcaption></figure>
}
