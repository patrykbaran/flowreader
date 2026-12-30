import '../src/styles/fonts.css'
import '../src/styles/book.css'
import './style.css'
import { CTX, flushPositions, fraction, savePosition, wordsAt } from '../src/core/position'
import type { Position, ReadingSettings, SavedPosition } from '../src/core/types'
import type { Command } from '../src/data/link'
import { base } from '../src/data/profiles'
import { SessionTracker } from '../src/data/sessions'
import { AutoScroll } from '../src/reader/autoscroll'
import { Content } from '../src/reader/content'
import { RsvpEngine } from '../src/reader/rsvp'
import { RsvpView } from '../src/reader/rsvpview'
import { ScrollView } from '../src/reader/scroll'
import { fontOf, fullDensity } from '../src/reader/typography'
import { keepAwake } from '../src/reader/wake'
import { sample } from './book'
import { Linked } from './linked'
import { Meter } from './meter'

const app = document.getElementById('app')!, root = document.documentElement
app.innerHTML = '<div class="host"></div><div class="hud"></div><div class="bar on"><button data-do="play"></button><button data-do="mode"></button><button data-do="slower">Wolniej</button><button data-do="faster">Szybciej</button><button data-do="smaller">Mniejszy tekst</button><button data-do="bigger">Większy tekst</button><button data-do="report"></button><span class="tempo"></span></div><div class="report" hidden></div>'
/** Set only in the reader's own build of the app: the address of their database. */
declare const __DB__: string
const $ = <T extends HTMLElement = HTMLElement>(q: string) => app.querySelector<T>(q)!
const host = $('.host'), hud = $('.hud'), bar = $('.bar'), report = $('.report'), buttons = [...bar.querySelectorAll('button')]

let mode: 'auto' | 'rsvp' = 'auto', playing = false, scale = 1, content: Content | null = null, text = '', perParagraph = 1, tracker: SessionTracker | null = null, pos: Position = { s: 0, o: 0 }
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
  for (const [k, v] of Object.entries({ '--u': u + 'px', '--side': side + 'px', '--r-font': fontOf('literata').css, '--r-size': x.size + 'px', '--r-line': String(x.line), '--r-para': x.para + 'em', '--r-weight': String(x.weight), '--r-letter': '0', '--r-word': '0', '--r-align': 'start', '--r-hyphens': 'manual', '--r-indent': x.indent ? '1' : '0', '--orp': x.orp })) root.style.setProperty(k, v)
}
/** The book's own classes; colors and sizes were removed when the phone imported it. */
const css = 'adoptedStyleSheets' in document ? new CSSStyleSheet() : null
if (css) document.adoptedStyleSheets = [css]
const metrics = () => ({ width: innerWidth, height: innerHeight, margin: side, top: innerHeight * 0.05, bottom: innerHeight * 0.05 })
const baseline = () => fullDensity(s(), innerWidth - 2 * side, text, perParagraph)

async function mount() {
  auto?.stop(); view?.destroy(); rsvp?.destroy(); word?.destroy(); auto = view = rsvp = word = null
  const c = content
  if (!c) return
  // The place is found by measuring lines, so the font has to be there first.
  await document.fonts.load(`${s().weight} 16px "Literata Variable"`, 'aą').catch(() => {})
  const book = c.book, count = book.sections.length
  if (mode === 'rsvp') {
    const w = (word = new RsvpView(host)); w.settings(s())
    rsvp = new RsvpEngine({ count, load: (i) => c.section(i), settings: s, onShow: (x) => w.show(x), onMove: (p, words, ms) => { if (ms) tracker?.run(ms, words); moved(p) }, onState: (on) => { if (!on && playing) paused() } })
    await rsvp.open(pos)
    return
  }
  const v = (view = new ScrollView(host, c, () => false, moved))
  await v.open(pos, metrics(), Math.round(innerHeight * 0.3))
  const k = baseline()
  auto = new AutoScroll({ target: v, adaptive: () => false, baseline: () => k, rate: () => (tempo.auto / 60) * (book.chars / Math.max(1, book.words)), onTick: (p, ms) => { const w = wordsAt(book, p) - wordsAt(book, pos); tracker?.run(ms, w > 0 && w < 200 ? w : 0); moved(p) }, onEnd: () => { v.driven = false; v.commit(); paused() } })
}
function show() {
  buttons[0].textContent = active() ? 'Pauza' : 'Czytaj'
  buttons[1].textContent = mode === 'auto' ? 'RSVP' : 'Autoscroll'
  buttons[6].textContent = link ? 'Telefon' : 'Wynik'
  const b = content?.book
  $('.tempo').textContent = b ? `${link ? Math.floor(fraction(b, pos) * 100) + '% · ' : ''}${tempo[mode]} sł./min` : ''
  bar.classList.toggle('on', !active())
  if (active()) (document.activeElement as HTMLElement | null)?.blur(); else if (report.hidden && !bar.contains(document.activeElement)) buttons[0].focus()
}
/** In the Android app the screen is kept on by the app itself. */
const awake = (on: boolean) => { const app = (window as { FlowTV?: { awake(on: boolean): void } }).FlowTV; if (app) app.awake(on); else keepAwake(on) }
function paused() {
  playing = false; meter.stop(); awake(false); show()
  if (tracker && link) { void tracker.save(); link.log(tracker.value) }
  link?.soon()
}
/** Every new place is kept here and, a little less often, told to the phone. */
let told = 0
function moved(p: Position) {
  pos = p
  const c = content
  if (!link || !c) return
  void c.section(p.s).then((x) => { if (pos === p && content === c) { last = { bookId: c.book.id, ...p, ctx: x.text.slice(p.o, p.o + CTX), frac: fraction(c.book, p), mode, at: Date.now() }; savePosition(last) } })
  if (playing && Date.now() - told > 5000) { told = Date.now(); link.soon(0) }
}
let last: SavedPosition | null = null
function play() {
  if (playing || !content) return
  if (mode === 'rsvp') { if (rsvp?.ended || !rsvp) return; playing = true; rsvp.play() } else {
    if (!view || !auto || view.finished) return
    playing = true; view.driven = true; auto.start(); meter.start()
  }
  if (tracker?.mode !== mode) tracker = new SessionTracker(content.book, mode, tempo[mode])
  awake(true); show(); link?.soon()
}
function pause() {
  if (!playing) return
  if (mode === 'rsvp') rsvp!.pause(); else { auto!.stop(); moved(view!.tick() ?? pos); view!.driven = false; view!.commit() }
  if (playing) paused()
}
const toggle = () => { if (waiting) { resume = !resume; show() } else if (playing) pause(); else play() }
let timer = 0
function say(t: string) { hud.textContent = t; hud.classList.add('on'); clearTimeout(timer); timer = window.setTimeout(() => hud.classList.remove('on'), 900) }
function setTempo(v: number) { tempo[mode] = Math.min(800, Math.max(60, v)); tracker?.tempo(tempo[mode]); if (active()) say(`${tempo[mode]} sł./min`); show(); link?.soon() }
const faster = (d: number) => setTempo(tempo[mode] + d * (mode === 'auto' ? 10 : 20))

/** Changes that need a new layout run one after another; only the last one gives the reading back, however fast the remote is pressed. */
function change(f: () => void | Promise<void>) {
  if (!waiting++) resume = playing
  pause()
  return (line = line.then(f).catch((e) => console.error(e)).then(() => { if (--waiting) return; if (resume) play(); else show(); link?.soon() }))
}
const rebuild = () => { style(); return mount() }
const setSize = (v: number) => change(() => { scale = Math.min(1.8, Math.max(0.6, Math.round(v * 10) / 10)); return rebuild() })
const size = (d: number) => setSize(scale + d * 0.1)
const setMode = (m: 'auto' | 'rsvp') => change(() => { if (mode === m) return; mode = m; return mount() })
/** Back or forward by a paragraph, or by a sentence in RSVP. */
function jump(d: 1 | -1) {
  if (!content) return
  if (mode === 'rsvp') return rsvp!.step(d, 'sentence')
  return change(async () => {
    const c = content!, count = c.book.sections.length, b = (await c.section(pos.s)).blocks
    let i = b.findIndex((o, k) => o <= pos.o && (b[k + 1] ?? Infinity) > pos.o) + d, n = pos.s
    // A few lines into a paragraph, going back means its beginning.
    if (d < 0 && pos.o - b[i + 1] > 80) i++
    if (i < 0) { if (!n) i = 0; else { n--; i = (await c.section(n)).blocks.length - 1 } } else if (i >= b.length) { if (n + 1 >= count) i = b.length - 1; else { n++; i = 0 } }
    const p = { s: n, o: (await c.section(n)).blocks[i] ?? 0 }
    await view!.go(p)
    moved(p)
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
/** One screen over the text: a title, a few words and buttons. */
function panel(title: string, body: string, acts: [string, string][] = [], code = '') {
  report.replaceChildren()
  const add = (tag: string, t: string, cls = '') => { const e = document.createElement(tag); e.textContent = t; e.className = cls; report.append(e); return e }
  add('h1', title)
  if (code) add('p', code, 'code')
  add('p', body, 'lead')
  for (const [k, t] of acts) add('button', t).dataset.do = k
  report.dataset.close = acts.some(([k]) => k === 'close') ? '1' : ''
  report.hidden = false; report.querySelector('button')?.focus()
}
const openPhone = () => { pause(); panel('Telefon', 'Połączony. Rozłączenie usunie książki z telewizora; w telefonie zostaną.', [['close', 'Wróć'], ['forget', 'Rozłącz']]) }
function openReport() {
  if (link) { openPhone(); return }
  pause()
  report.innerHTML = '<h1>Wynik próby</h1><dl></dl><button data-do="close">Wróć</button> <small>Zrób zdjęcie tego ekranu. Nic nie zostało wysłane.</small>'
  for (const [k, v] of facts()) { const d = document.createElement('div'), t = document.createElement('dt'), x = document.createElement('dd'); t.textContent = k; x.textContent = v; d.append(t, x); report.querySelector('dl')!.append(d) }
  report.dataset.close = '1'; report.hidden = false; report.querySelector('button')!.focus()
}
function closeReport() { report.hidden = true; buttons[buttons.length - 1].focus() }

// --- remote ---
const actions: Record<string, () => void> = {
  play: toggle, mode: () => setMode(mode === 'auto' ? 'rsvp' : 'auto'), slower: () => faster(-1), faster: () => faster(1), smaller: () => size(-1), bigger: () => size(1), report: openReport, close: closeReport, forget: () => void link!.forget(),
}
window.addEventListener('keydown', (e: KeyboardEvent) => {
  seen(e.key && e.key !== 'Unidentified' ? e.key : 'kod ' + e.keyCode)
  const k = e.key, open = !report.hidden, done = () => e.preventDefault(), back = ['Escape', 'GoBack', 'BrowserBack', 'Backspace'].includes(k)
  if (k === 'Enter' && e.repeat) { done(); return }
  if (open) {
    if (back) { if (report.dataset.close) { done(); closeReport() } return }
    const bs = [...report.querySelectorAll('button')], i = bs.indexOf(document.activeElement as HTMLButtonElement), d = k === 'ArrowRight' || k === 'ArrowDown' ? 1 : k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 0
    if (d) { done(); bs[Math.min(bs.length - 1, Math.max(0, i + d))]?.focus() } else if (k === 'Enter') { done(); (bs[i] ?? bs[0])?.click() }
    return
  }
  // Back stops the text first; pressed again, it leaves.
  if (back) { if (active()) { done(); toggle() } return }
  if (['MediaPlayPause', 'MediaPlay', 'MediaPause', ' '].includes(k)) { done(); toggle() } else if (k === 'ArrowUp' || k === 'ArrowDown') { done(); faster(k === 'ArrowUp' ? 1 : -1) } else if (k === 'ArrowLeft' || k === 'ArrowRight') {
    done()
    const d = k === 'ArrowRight' ? 1 : -1
    if (active()) jump(d); else { const i = buttons.indexOf(document.activeElement as HTMLButtonElement); buttons[i < 0 ? 0 : Math.min(buttons.length - 1, Math.max(0, i + d))].focus() }
  } else if (k === 'Enter') {
    done()
    const b = document.activeElement as HTMLElement | null
    if (!active() && bar.contains(b)) b!.click(); else toggle()
  }
})
addEventListener('mousemove', () => { pointer = true })
app.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-do]')
  if (b) actions[b.dataset.do!](); else if (report.hidden) toggle()
})
addEventListener('resize', () => change(rebuild))
document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); void flushPositions(); void link?.tell(false, true) } else link?.soon() })

/** Puts a book on the screen at the given place, not yet moving. */
function load(c: Content, p: Position) {
  const end = change(async () => {
  if (content !== c) { content?.destroy(); tracker = null }
  content = c; last = null
  const n = c.book.sections.length, at = Math.min(p.s, n - 1)
  const mid = await c.section(c.book.sections.reduce((b, x, i, a) => (x.chars > a[b].chars ? i : b), 0))
  text = mid.text.slice(200, 900); perParagraph = mid.text.length / Math.max(1, mid.blocks.length)
  css?.replaceSync(c.book.css)
  pos = { s: at, o: Math.max(0, Math.min(p.o, c.book.sections[at].chars - 1)) }
  report.hidden = true
  await mount()
  })
  resume = false
  return end
}
function unload() { const end = change(async () => { content?.destroy(); content = null; last = null; await mount() }); resume = false; return end }
const commands: Record<Command['do'], (v: never) => unknown> = {
  play: () => { if (!active()) toggle() }, pause: () => { if (active()) toggle() }, back: () => jump(-1), next: () => jump(1), hello: () => {}, tempo: setTempo as (v: never) => void, mode: setMode as (v: never) => unknown, size: setSize as (v: never) => unknown,
}
let fetching = false
const link: Linked | null = __DB__ ? new Linked(__DB__, {
  code: (c) => { if (c === null) return; if (content) void unload(); if (c) panel('Połącz z telefonem', 'W telefonie otwórz FlowReadera, a w nim Ustawienia i Telewizor. Wpisz tam ten kod.', [], c.slice(0, 4) + ' ' + c.slice(4)); else panel('Brak połączenia', 'Sprawdź internet w telewizorze. Próbuję ponownie.') },
  empty: () => panel('Wybierz książkę w telefonie', 'Otwórz ją i dotknij znaku telewizora obok ustawień wyglądu.'),
  loading: (title, f) => { if (f === null) { fetching = false; if (content) { report.hidden = true; show() } else link!.paired && panel('Nie udało się pobrać książki', 'Dotknij znaku telewizora w telefonie jeszcze raz.'); return } if (!fetching) pause(); fetching = true; panel(title, `Pobieram książkę: ${Math.floor(f * 100)}%`) },
  open: async (book, p, start) => {
    fetching = false
    if (start) { tempo.auto = start.wpm.auto; tempo.rsvp = start.wpm.rsvp; mode = start.mode }
    await load(new Content(book), p ?? { s: 0, o: 0 }); if (p) last = p
  },
  place: (p) => {
    const c = content
    if (!c || active() || p.bookId !== c.book.id || (last && last.at >= p.at) || (p.s === pos.s && p.o === pos.o)) return
    void load(c, p).then(() => { last = p; savePosition(p) })
  },
  command: async (c) => { if (!report.hidden && report.dataset.close) closeReport(); if (content && report.hidden) await commands[c.do](('v' in c ? c.v : undefined) as never) },
  state: () => ({ book: content?.book.id ?? null, playing: active(), ended: !!(mode === 'rsvp' ? rsvp?.ended : view?.finished), mode, wpm: { ...tempo }, scale, pos: last }),
}) : null

style()
if (link) void link.start(); else void load(sample, pos)
