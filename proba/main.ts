import '../src/styles/app.css'
import './style.css'
import type { Voice } from 'runntime/zoo'
import en from './texts/en.json'
import pl from './texts/pl.json'
import enF from './voices/en_female_narrator.json'
import enM from './voices/en_male_narrator_1.json'
import plM from './voices/pl_male_standard.json'
import { plan } from './plan.ts'
import { Player } from './player.ts'

type Raw = { transcript: string; frames: number; speech_frames: number; codes: number[]; language: string }
const voice = (r: Raw, language = r.language): Voice => ({ codes: Int32Array.from(r.codes), frames: r.frames, transcript: r.transcript, speechFrames: r.speech_frames, language: language as Voice['language'] })
const voices = [
  { name: 'Polski, męski', voice: voice(plM), book: pl },
  { name: 'Polski, kobiecy (eksperymentalny)', voice: voice(enF, 'pl'), book: pl },
  { name: 'Angielski, kobiecy', voice: voice(enF), book: en },
  { name: 'Angielski, męski', voice: voice(enM), book: en },
]

const root = document.getElementById('app')!
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: object = {}, ...kids: (Node | string)[]) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e }
const store = { get: (k: string) => { try { return localStorage.getItem('lektor-' + k) } catch { return null } }, set: (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem('lektor-' + k); else localStorage.setItem('lektor-' + k, v) } catch { /* private mode */ } } }

const dark = matchMedia('(prefers-color-scheme: dark)')
const theme = () => { document.documentElement.dataset.theme = dark.matches ? 'dark' : 'light'; document.querySelector('meta[name=theme-color]')!.setAttribute('content', dark.matches ? '#000000' : '#ffffff') }
theme(); dark.addEventListener('change', theme)

// If iOS kills the page for using too much memory, nothing can be reported afterwards, so the stage is written down beforehand.
const crashed = store.get('stage')
addEventListener('pagehide', () => store.set('stage', null))

let spans: HTMLElement[] = [], shown = -1, touched = 0
const player = new Player(() => draw())
const select = el('select', { ariaLabel: 'Głos' }, ...voices.map((v, i) => el('option', { value: String(i) }, v.name)))
const speed = el('select', { ariaLabel: 'Tempo' }, ...[0.9, 1, 1.1, 1.25, 1.5].map((r) => el('option', { value: String(r), selected: r === 1 }, r.toLocaleString('pl') + '×')))
const main = el('button', { className: 'go' }), note = el('p', { className: 'note' }), bar = el('i'), track = el('div', { className: 'track' }, bar)
const text = el('article'), report = el('pre'), copy = el('button', { className: 'link' }, 'Kopiuj wyniki'), jump = el('button', { className: 'link' }, 'Wyniki próby'), wipe = el('button', { className: 'link' }, 'Usuń pobrany głos')
root.append(
  el('h1', {}, 'Lektor, próba'), el('div', { className: 'pair' }, select, speed), jump, text,
  el('section', {}, el('h2', {}, 'Wyniki'), report, el('div', { className: 'pair' }, copy, wipe)),
  el('p', { className: 'legal' }, 'Głos: Reverb-TTS, Software Mansion (CC BY-NC 4.0), kodek Higgs Audio v2 (Boson AI). Mowa jest wygenerowana przez AI. Teksty: Bolesław Prus, Lewis Carroll (domena publiczna).'),
  el('footer', {}, track, note, main),
)

function open() {
  const v = voices[Number(select.value)], pieces = plan(v.book.text, v.book.lang)
  text.lang = v.book.lang; text.replaceChildren(); spans = []; shown = -1
  let p: HTMLElement | null = null, para = -1
  pieces.forEach((x, i) => {
    if (x.para !== para) { para = x.para; text.append(p = el('p')) }
    const s = el('span', {}, x.text); s.onclick = () => { if (player.phase === 'ready') { touched = 0; player.seek(i) } }
    spans.push(s); p!.append(s)
  })
  player.open(pieces, v.voice, v.book.title, v.book.author)
}

const n = (x: number, d = 1) => x.toLocaleString('pl', { minimumFractionDigits: d, maximumFractionDigits: d })
const time = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
function results() {
  const s = player.stats, sorted = [...s.speeds].sort((a, b) => a - b)
  return [
    crashed ? `Poprzednia próba została przerwana: ${crashed}` : '',
    `WebGPU: ${'gpu' in navigator ? 'jest' : 'brak'}${s.gpu ? ` (${s.gpu}${s.f16 ? ', f16' : ''})` : ''}`,
    s.load ? `Uruchomienie: ${n(s.load)} s, pobrano ${Math.round(s.net / 1e6)} MB` : '',
    s.first ? `Czas do pierwszego słowa: ${n(s.first)} s` : '',
    sorted.length ? `Szybkość: ${n(sorted[sorted.length >> 1])}× odsłuchu, najwolniej ${n(s.slowest)}× (${sorted.length} fragm.)` : '',
    `Przerwy w czytaniu: ${s.stalls}`,
    ...s.locks.map((l) => `Zablokowany ${time(l.away)}: grał ${time(l.played)}, w tle przygotował ${l.made} fragm., zapas na starcie ${time(l.ahead)}`),
    s.lost ? `Utrata karty graficznej: ${s.lost}` : '', ...s.errors.map((e) => `Błąd: ${e}`),
    `Ekran ${innerWidth}×${innerHeight}, ${matchMedia('(display-mode: standalone)').matches ? 'z ekranu głównego' : 'w przeglądarce'}`,
  ].filter(Boolean).join('\n')
}

function draw() {
  const { phase } = player, gpu = 'gpu' in navigator
  store.set('stage', phase === 'loading' ? 'podczas uruchamiania głosu' : player.playing ? `podczas czytania${document.hidden ? ' przy zablokowanym ekranie' : ''}` : null)
  main.disabled = phase === 'loading' || !gpu
  main.textContent = phase === 'ready' ? (player.playing ? 'Pauza' : 'Słuchaj') : phase === 'loading' ? 'Uruchamianie…' : phase === 'failed' ? 'Spróbuj ponownie' : store.get('have') ? 'Uruchom lektora' : 'Pobierz lektora (ok. 240 MB)'
  track.hidden = phase !== 'loading'; bar.style.transform = `scaleX(${player.progress})`
  note.textContent = !gpu ? 'Ta przeglądarka nie ma WebGPU. Potrzebny jest iOS 26 lub nowszy.' : phase === 'failed' ? player.failure : phase === 'loading' ? `${Math.round(player.progress * 100)}%`
    : phase === 'ready' ? (player.waiting ? 'Przygotowuję głos…' : `Zapas: ${time(player.ahead)}`) : 'Model pobiera się z Hugging Face. Tekst nie opuszcza telefonu.'
  if (phase === 'ready') store.set('have', '1')
  wipe.hidden = phase !== 'ready'
  if (player.current !== shown) {
    spans[shown]?.classList.remove('on'); shown = player.current
    const s = spans[shown]; s?.classList.add('on')
    if (s && player.playing && Date.now() - touched > 4000) { const r = s.getBoundingClientRect(); if (r.top < 90 || r.bottom > innerHeight - 210) scrollTo({ top: scrollY + r.top - innerHeight * 0.3, behavior: 'smooth' }) }
  }
  report.textContent = results()
}

main.onclick = () => { if (player.phase === 'ready') player.toggle(); else { void navigator.storage?.persist?.(); player.load() } }
select.onchange = open
speed.onchange = () => player.rate(Number(speed.value))
jump.onclick = () => { touched = Date.now(); report.scrollIntoView({ block: 'center' }) }
copy.onclick = async () => { await navigator.clipboard.writeText(results()); copy.textContent = 'Skopiowano'; setTimeout(() => { copy.textContent = 'Kopiuj wyniki' }, 1500) }
wipe.onclick = () => { if (confirm('Usunąć pobrany głos? Zwolni się ok. 240 MB, a przy następnej próbie trzeba będzie go pobrać ponownie.')) { store.set('have', null); player.forget() } }
for (const e of ['touchmove', 'wheel'] as const) addEventListener(e, () => { touched = Date.now() }, { passive: true })
;(function frame() { if (player.playing) player.follow(); requestAnimationFrame(frame) })()
Object.assign(window, { player })
open(); draw()
