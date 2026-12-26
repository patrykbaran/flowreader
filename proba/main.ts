import '../src/styles/app.css'
import './style.css'
import en from './texts/en.json'
import pl from './texts/pl.json'
import { encoding, type Voice } from './cloud.ts'
import { LIMIT, used } from './meter.ts'
import { plan } from './plan.ts'
import { Player } from './player.ts'

const books = [
  { name: 'Polski', language: 'pl-PL', book: pl },
  { name: 'Angielski (USA)', language: 'en-US', book: en },
  { name: 'Angielski (Wielka Brytania)', language: 'en-GB', book: en },
]
/** Google offers the same thirty voices in every language. */
const men = 'Algieba Achird Algenib Alnilam Charon Enceladus Fenrir Iapetus Orus Puck Rasalgethi Sadachbia Sadaltager Schedar Umbriel Zubenelgenubi'.split(' ')
const women = 'Achernar Aoede Autonoe Callirrhoe Despina Erinome Gacrux Kore Laomedeia Leda Pulcherrima Sulafat Vindemiatrix Zephyr'.split(' ')

const root = document.getElementById('app')!
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: object = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e }
const store = { get: (k: string) => { try { return localStorage.getItem('lektor-' + k) } catch { return null } }, set: (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem('lektor-' + k); else localStorage.setItem('lektor-' + k, v) } catch { /* private mode */ } } }

const dark = matchMedia('(prefers-color-scheme: dark)')
const theme = () => { document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light'; document.querySelector('meta[name=theme-color]')!.setAttribute('content', dark.matches ? '#000000' : '#ffffff') }
theme(); dark.addEventListener('change', theme)

// The first trial kept up to 390 MB of its own voice on the phone; nothing uses it any more.
void navigator.storage?.getDirectory?.().then((d) => d.removeEntry('lektor-proba', { recursive: true })).catch(() => {})
store.set('have', null); store.set('stage', null)

let spans: HTMLElement[] = [], shown = -1, touched = 0, sound = ''
const player = new Player(() => draw())
const lang = el('select', { ariaLabel: 'Język' }, ...books.map((b, i) => el('option', { value: String(i) }, b.name)))
const group = (label: string, names: string[]) => el('optgroup', { label }, ...names.map((x) => el('option', { value: x }, x)))
const who = el('select', { ariaLabel: 'Głos' }, group('Męskie', men), group('Żeńskie', women))
const speed = el('select', { ariaLabel: 'Tempo' }, ...[0.9, 1, 1.1, 1.25, 1.5].map((r) => el('option', { value: String(r), selected: r === 1 }, r.toLocaleString('pl') + '×')))
const field = el('input', { type: 'text', placeholder: 'Klucz API Google Cloud', ariaLabel: 'Klucz API', autocomplete: 'off', autocapitalize: 'off', spellcheck: false, enterKeyHint: 'done' })
const setup = el('form', { className: 'setup' }, el('p', {}, 'Klucz zostaje w tym telefonie i trafia tylko do Google. Google dostaje też tekst, którego słuchasz.'), field)
const main = el('button', { className: 'go' }), note = el('p', { className: 'note' })
const text = el('article'), report = el('pre'), copy = el('button', { className: 'link' }, 'Kopiuj wyniki'), jump = el('button', { className: 'link' }, 'Wyniki próby'), wipe = el('button', { className: 'link' }, 'Usuń klucz')
const ready = el('div', {}, el('div', { className: 'pair' }, lang), el('div', { className: 'pair' }, who, speed), jump, text,
  el('section', {}, el('h2', {}, 'Wyniki'), report, el('div', { className: 'pair' }, copy, wipe)),
  el('p', { className: 'legal' }, 'Mowa jest wygenerowana przez AI (Google Cloud Text-to-Speech). Teksty: Bolesław Prus, Lewis Carroll (domena publiczna).'))
root.append(el('h1', {}, 'Lektor, próba'), setup, ready, el('footer', {}, note, main))

const voice = (): Voice => ({ language: books[Number(lang.value)].language, name: who.value })
function open() {
  const { book } = books[Number(lang.value)], pieces = plan(book.text, book.lang)
  text.lang = book.lang; text.replaceChildren(); spans = []; shown = -1
  let p: HTMLElement | null = null, para = -1
  pieces.forEach((x, i) => {
    if (x.para !== para) { para = x.para; text.append(p = el('p')) }
    const s = el('span', {}, x.text); s.onclick = () => { touched = 0; player.seek(i) }
    spans.push(s); p!.append(s)
  })
  player.open(pieces, voice(), book.title, book.author)
}

const n = (x: number, d = 1) => x.toLocaleString('pl', { minimumFractionDigits: d, maximumFractionDigits: d })
const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
function results() {
  const s = player.stats, w = [...s.waits].sort((a, b) => a - b)
  return [
    `Głos: ${voice().language} ${who.value}, tempo ${speed.selectedOptions[0].text}`,
    `Wysłuchano ${time(s.listened)}`,
    `Znaki w tym miesiącu: ${used().toLocaleString('pl')} z ${LIMIT.toLocaleString('pl')}`,
    s.first ? `Czas do pierwszego słowa: ${n(s.first)} s` : '',
    w.length ? `Odpowiedź Google: zwykle ${n(w[w.length >> 1] / 1000)} s, najdłużej ${n(w.at(-1)! / 1000)} s (${w.length} fragm., ${n(s.bytes / 1e6)} MB, ${sound})` : '',
    `Przerwy w czytaniu: ${s.stalls}`,
    ...s.locks.map((l) => `Zablokowany ${time(l.away)}: grał ${time(l.played)}, w tle pobrał ${l.made} fragm., zapas na starcie ${time(l.ahead)}`),
    ...s.pauses.map((x) => `Zatrzymanie: ${x}`), ...s.errors.map((e) => `Błąd: ${e}`),
    `Ekran ${innerWidth}×${innerHeight}, ${matchMedia('(display-mode: standalone)').matches ? 'z ekranu głównego' : 'w przeglądarce'}`,
  ].filter(Boolean).join('\n')
}

function draw() {
  const has = !!player.key
  setup.hidden = has; ready.hidden = !has
  main.textContent = !has ? 'Zapisz klucz' : player.playing ? 'Pauza' : player.failure ? 'Spróbuj ponownie' : 'Słuchaj'
  note.textContent = !has ? '' : player.failure || (player.retrying && player.waiting ? 'Brak odpowiedzi, próbuję ponownie…' : player.waiting ? 'Przygotowuję głos…' : player.playing ? `Zapas: ${time(player.ahead)}` : '')
  if (player.current !== shown) {
    spans[shown]?.classList.remove('on'); shown = player.current
    const s = spans[shown]; s?.classList.add('on')
    if (s && player.playing && Date.now() - touched > 4000) { const r = s.getBoundingClientRect(); if (r.top < 90 || r.bottom > innerHeight - 210) scrollTo({ top: scrollY + r.top - innerHeight * 0.3, behavior: 'smooth' }) }
  }
  report.textContent = results()
}

function save() {
  const k = field.value.trim()
  if (!k) return field.focus()
  store.set('klucz', k); player.key = k; field.value = ''; field.blur(); draw()
}
setup.onsubmit = (e) => { e.preventDefault(); save() }
main.onclick = () => { if (player.key) player.toggle(); else save() }
lang.onchange = open
who.onchange = () => { store.set('glos', who.value); player.speaker(voice()) }
speed.onchange = () => { player.rate(Number(speed.value)); draw() }
jump.onclick = () => { touched = Date.now(); report.scrollIntoView({ block: 'center' }) }
copy.onclick = async () => { await navigator.clipboard.writeText(results()); copy.textContent = 'Skopiowano'; setTimeout(() => { copy.textContent = 'Kopiuj wyniki' }, 1500) }
wipe.onclick = () => { if (confirm('Usunąć klucz z tego telefonu?')) { store.set('klucz', null); player.key = ''; open(); scrollTo(0, 0) } }
for (const e of ['touchmove', 'wheel'] as const) addEventListener(e, () => { touched = Date.now() }, { passive: true })
;(function frame() { if (player.playing) player.follow(); requestAnimationFrame(frame) })()
Object.assign(window, { player })
void encoding().then((e) => { sound = e === 'MP3' ? 'MP3' : 'Opus'; draw() })
who.value = store.get('glos') ?? 'Algieba'; if (!who.value) who.value = 'Algieba'
player.key = store.get('klucz') ?? ''
open(); draw()
