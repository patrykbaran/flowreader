import '../src/styles/fonts.css'
import './style.css'
import type { Position, ReadingSettings } from '../src/core/types'
import { base } from '../src/data/profiles'
import { AutoScroll } from '../src/reader/autoscroll'
import { RsvpEngine } from '../src/reader/rsvp'
import { RsvpView } from '../src/reader/rsvpview'
import { ScrollView } from '../src/reader/scroll'
import { fontOf, fullDensity } from '../src/reader/typography'
import { keepAwake } from '../src/reader/wake'
import { chars, content, sections, total } from './book'
import { Meter } from './meter'

const app = document.getElementById('app')!, root = document.documentElement
app.innerHTML = '<div class="host"></div><div class="hud"></div><div class="bar on"><button data-do="play"></button><button data-do="mode"></button><button data-do="slower">Wolniej</button><button data-do="faster">Szybciej</button><button data-do="smaller">Mniejszy tekst</button><button data-do="bigger">Większy tekst</button><button data-do="report">Wynik</button><span class="tempo"></span></div><div class="report" hidden></div>'
const $ = <T extends HTMLElement = HTMLElement>(q: string) => app.querySelector<T>(q)!
const host = $('.host'), hud = $('.hud'), bar = $('.bar'), report = $('.report'), buttons = [...bar.querySelectorAll('button')]

let mode: 'auto' | 'rsvp' = 'auto', playing = false, scale = 1, pos: Position = { s: 0, o: 0 }
let view: ScrollView | null = null, auto: AutoScroll | null = null, word: RsvpView | null = null, rsvp: RsvpEngine | null = null
/** One unit is 1/540 of the height, whatever size the television reports. */
let u = 1, side = 0
let line: Promise<unknown> = Promise.resolve(), waiting = 0, resume = false
/** Reading, or about to go on after a change. */
const active = () => (waiting ? resume : playing)
const tempo = { auto: 200, rsvp: 300 }, meter = new Meter()
const s = (): ReadingSettings => ({ ...base, font: 'literata', align: 'left', hyphens: false, size: 27 * scale * u, line: 1.55, autoWpm: tempo.auto, rsvpWpm: tempo.rsvp, rsvpSize: 66 * scale * u, orp: '#d08a4e' })

function style() {
  u = Math.min(innerHeight, (innerWidth * 9) / 16) / 540
  const x = s()
  // About sixty characters in a line.
  side = Math.round(Math.max(innerWidth * 0.08, (innerWidth - x.size * 28) / 2))
  for (const [k, v] of Object.entries({ '--u': u + 'px', '--side': side + 'px', '--r-font': fontOf('literata').css, '--r-size': x.size + 'px', '--r-line': String(x.line), '--r-para': x.para + 'em', '--orp': x.orp })) root.style.setProperty(k, v)
}
const metrics = () => ({ width: innerWidth, height: innerHeight, margin: side, top: innerHeight * 0.05, bottom: innerHeight * 0.05 })
const baseline = () => fullDensity(s(), innerWidth - 2 * side, sections[1].text.slice(200, 900), sections[1].text.length / sections[1].blocks.length)

async function mount() {
  auto?.stop(); view?.destroy(); rsvp?.destroy(); word?.destroy(); auto = view = rsvp = word = null
  if (mode === 'rsvp') {
    const w = (word = new RsvpView(host)); w.settings(s())
    rsvp = new RsvpEngine({ count: sections.length, load: (i) => content.section(i), settings: s, onShow: (c) => w.show(c), onMove: (p) => { pos = p }, onState: (on) => { if (!on && playing) paused() } })
    await rsvp.open(pos)
    return
  }
  const v = (view = new ScrollView(host, content, () => false, (p) => { pos = p }))
  await v.open(pos, metrics(), Math.round(innerHeight * 0.3))
  let k = baseline()
  auto = new AutoScroll({ target: v, adaptive: () => false, baseline: () => k, rate: () => (tempo.auto / 60) * (chars / total), onTick: (p) => { pos = p }, onEnd: () => { v.driven = false; v.commit(); paused() } })
  // The font may arrive after the first measurement.
  void document.fonts.ready.then(() => { k = baseline() })
}
function show() {
  buttons[0].textContent = active() ? 'Pauza' : 'Czytaj'
  buttons[1].textContent = mode === 'auto' ? 'RSVP' : 'Autoscroll'
  $('.tempo').textContent = `${tempo[mode]} sł./min`
  bar.classList.toggle('on', !active())
  if (active()) (document.activeElement as HTMLElement | null)?.blur(); else if (report.hidden && !bar.contains(document.activeElement)) buttons[0].focus()
}
function paused() { playing = false; meter.stop(); keepAwake(false); show() }
function play() {
  if (playing) return
  if (mode === 'rsvp') { if (rsvp?.ended || !rsvp) return; playing = true; rsvp.play() } else {
    if (!view || !auto || view.finished) return
    playing = true; view.driven = true; auto.start(); meter.start()
  }
  keepAwake(true); show()
}
function pause() {
  if (!playing) return
  if (mode === 'rsvp') rsvp!.pause(); else { auto!.stop(); pos = view!.tick() ?? pos; view!.driven = false; view!.commit() }
  if (playing) paused()
}
const toggle = () => { if (waiting) { resume = !resume; show() } else if (playing) pause(); else play() }
let timer = 0
function say(t: string) { hud.textContent = t; hud.classList.add('on'); clearTimeout(timer); timer = window.setTimeout(() => hud.classList.remove('on'), 900) }
function faster(d: number) { tempo[mode] = Math.min(800, Math.max(60, tempo[mode] + d * (mode === 'auto' ? 10 : 20))); if (active()) say(`${tempo[mode]} sł./min`); show() }

/** Changes that need a new layout run one after another; only the last one gives the reading back, however fast the remote is pressed. */
function change(f: () => void | Promise<void>) {
  if (!waiting++) resume = playing
  pause()
  line = line.then(f).then(() => { if (--waiting) return; if (resume) play(); else show() })
}
const rebuild = () => { style(); return mount() }
const size = (d: number) => change(() => { scale = Math.min(1.8, Math.max(0.6, scale + d * 0.1)); return rebuild() })
/** Back or forward by a paragraph, or by a sentence in RSVP. */
function jump(d: 1 | -1) {
  if (mode === 'rsvp') { void rsvp!.step(d, 'sentence'); return }
  change(async () => {
    const b = sections[pos.s].blocks
    let i = b.findIndex((o, k) => o <= pos.o && (b[k + 1] ?? Infinity) > pos.o) + d, n = pos.s
    // A few lines into a paragraph, going back means its beginning.
    if (d < 0 && pos.o - b[i + 1] > 80) i++
    if (i < 0) { if (!n) i = 0; else { n--; i = sections[n].blocks.length - 1 } } else if (i >= b.length) { if (n + 1 >= sections.length) i = b.length - 1; else { n++; i = 0 } }
    pos = { s: n, o: sections[n].blocks[i] }
    await view!.go(pos)
  })
}

// --- result ---
const keys: string[] = []
let pointer = false
const seen = (k: string) => { if (!keys.includes(k)) { keys.push(k); if (keys.length > 14) keys.shift() } }
const pl = (n: number, d = 0) => n.toLocaleString('pl', { maximumFractionDigits: d })
function facts(): [string, string][] {
  const r = meter.result, ua = navigator.userAgent, has = (k: string, ok: boolean) => (ok ? '' : k)
  const missing = [has('WebRTC', 'RTCPeerConnection' in window), has('WebSocket', 'WebSocket' in window), has('baza danych', 'indexedDB' in window), has('praca offline', 'serviceWorker' in navigator), has('blokada wygaszacza', 'wakeLock' in navigator),
    has('zaznaczenia', typeof CSS !== 'undefined' && 'highlights' in CSS), has('style w kodzie', 'adoptedStyleSheets' in document)].filter(Boolean)
  return [
    ['Płynność', !r || r.seconds < 20 ? 'Za mało danych. Włącz autoscroll na minutę i wróć tutaj.' : `${pl(r.hz)} klatek/s, spóźnione ${pl(r.late * 100, 2)}%, najdłuższa przerwa ${pl(r.longest)} ms, zmierzone ${pl(r.seconds)} s`],
    ['Ekran', `${innerWidth} × ${innerHeight}, gęstość ${pl(devicePixelRatio, 2)}`],
    ['Przeglądarka', /(?:Chrome|Firefox)\/\d+/.exec(ua)?.[0].replace('/', ' ') ?? 'nieznana'],
    ['Pilot', `${keys.join(', ') || 'żaden przycisk nie dotarł'}${pointer ? '; kursor' : ''}`],
    ['Brakuje', missing.join(', ') || 'niczego'],
    ['Urządzenie', ua],
  ]
}
function openReport() {
  pause()
  report.innerHTML = '<h1>Wynik próby</h1><dl></dl><button data-do="close">Wróć</button> <small>Zrób zdjęcie tego ekranu. Nic nie zostało wysłane.</small>'
  for (const [k, v] of facts()) { const d = document.createElement('div'), t = document.createElement('dt'), x = document.createElement('dd'); t.textContent = k; x.textContent = v; d.append(t, x); report.querySelector('dl')!.append(d) }
  report.hidden = false; report.querySelector('button')!.focus()
}
function closeReport() { report.hidden = true; buttons[buttons.length - 1].focus() }

// --- remote ---
const actions: Record<string, () => void> = {
  play: toggle, mode: () => change(() => { mode = mode === 'auto' ? 'rsvp' : 'auto'; return mount() }), slower: () => faster(-1), faster: () => faster(1), smaller: () => size(-1), bigger: () => size(1), report: openReport, close: closeReport,
}
window.addEventListener('keydown', (e: KeyboardEvent) => {
  seen(e.key && e.key !== 'Unidentified' ? e.key : 'kod ' + e.keyCode)
  const k = e.key, open = !report.hidden, done = () => e.preventDefault()
  if (open) { if (['Escape', 'GoBack', 'BrowserBack', 'Backspace'].includes(k)) { done(); closeReport() } return }
  if (['MediaPlayPause', 'MediaPlay', 'MediaPause', ' '].includes(k)) { done(); toggle() } else if (k === 'ArrowUp' || k === 'ArrowDown') { done(); faster(k === 'ArrowUp' ? 1 : -1) } else if (k === 'ArrowLeft' || k === 'ArrowRight') {
    done()
    const d = k === 'ArrowRight' ? 1 : -1
    if (active()) jump(d); else { const i = buttons.indexOf(document.activeElement as HTMLButtonElement); buttons[i < 0 ? 0 : Math.min(buttons.length - 1, Math.max(0, i + d))].focus() }
  } else if (k === 'Enter') {
    // Paused, the browser itself presses the focused button.
    if (active()) { done(); toggle() } else if (!bar.contains(document.activeElement)) { done(); play() }
  }
})
addEventListener('mousemove', () => { pointer = true })
app.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-do]')
  if (b) actions[b.dataset.do!](); else if (report.hidden) toggle()
})
addEventListener('resize', () => change(rebuild))
document.addEventListener('visibilitychange', () => { if (document.hidden) pause() })

style()
line = mount().then(show)
