import type { Voice } from 'runntime/zoo'
import type { Piece } from './plan.ts'
import { RATE, wav } from './wav.ts'
import type { FromWorker, ToWorker } from './worker.ts'

/** Seconds of speech prepared ahead. iOS may stop the GPU while the screen is locked, so playback has to live off this. */
const AHEAD = 600
/** Seconds needed before sound starts when generation is barely faster than speech; a fast phone starts at once. */
const CUSHION = 12
/** With this much speech ready, work slows down to a pace only slightly above listening: short rests keep the phone cooler than one long burst. */
const COMFORT = 120
const GROWTH = 1.15
export type Phase = 'idle' | 'loading' | 'ready' | 'failed'
export interface Lock { away: number; played: number; made: number; ahead: number }
export interface Work { t: number; ms: number; seconds: number }
export interface Stats { listened: number; work: Work[]; load: number; first: number; speeds: number[]; stalls: number; lost: number; slowest: number; locks: Lock[]; net: number; f16: boolean; gpu: string; errors: string[] }

/** Generates speech in a worker, sentence by sentence, and plays it through one media element, which iOS keeps alive on the lock screen. */
export class Player {
  readonly audio = new Audio()
  phase: Phase = 'idle'
  progress = 0
  failure = ''
  playing = false
  waiting = false
  current = 0
  steps = 4
  stats: Stats = { listened: 0, work: [], load: 0, first: 0, speeds: [], stalls: 0, lost: 0, slowest: 0, locks: [], net: 0, f16: false, gpu: '', errors: [] }
  private worker: Worker | null = null
  private pieces: Piece[] = []
  private voice!: Voice
  /** Changes with every new text or voice, so late clips of the previous one are dropped. */
  private key = 0
  private clips = new Map<number, Int16Array>()
  private bad = new Set<number>()
  private busy = -1
  private line: { i: number; from: number; to: number }[] = []
  private url = ''
  private asked = 0
  private heard = 0
  private away: { t: number; heard: number; made: number; ahead: number } | null = null
  private made = 0
  /** Losses of the graphics card in a row, on a visible page, without a single finished sentence. */
  private misses = 0
  private restUntil = 0
  private wake = 0
  private ticked = 0

  constructor(private changed: () => void) {
    const a = this.audio
    a.preload = 'auto'; a.setAttribute('playsinline', '')
    a.addEventListener('ended', () => { if (this.line.length) { this.heard += a.duration || 0; this.next(this.line.at(-1)!.i + 1) } })
    a.addEventListener('timeupdate', () => { this.tick(); this.follow() })
    // Pausing from the lock screen or by another app arrives here without a tap on the page.
    a.addEventListener('pause', () => { if (!a.ended && this.playing && !this.waiting && this.line.length) { this.playing = false; this.changed() } })
    a.addEventListener('play', () => { if (this.line.length && !this.playing) { this.playing = true; this.changed() } })
    document.addEventListener('visibilitychange', () => this.visibility())
    const ms = navigator.mediaSession
    ms?.setActionHandler('play', () => this.play()); ms?.setActionHandler('pause', () => this.pause())
    ms?.setActionHandler('nexttrack', () => this.jump(1)); ms?.setActionHandler('previoustrack', () => this.jump(-1))
  }

  get length() { return this.pieces.length }
  /** Seconds of finished speech after the point being heard. */
  get ahead() {
    let s = 0
    for (let i = this.current + 1; i < this.pieces.length; i++) { const c = this.clips.get(i); if (!c) { if (this.bad.has(i)) continue; break } s += c.length / RATE + this.pieces[i].pause }
    return s
  }
  /** Whether playing from the current piece will not run dry right away. */
  private get enough() {
    const c = this.clips.get(this.current)
    if (!c) return false
    const recent = this.stats.speeds.slice(-4), speed = recent.length ? Math.min(...recent) : 0
    let end = this.current + 1
    while (end < this.pieces.length && (this.clips.has(end) || this.bad.has(end))) end++
    return speed > 2.5 || end === this.pieces.length || c.length / RATE + this.ahead >= CUSHION
  }
  private get total() { return this.heard + (this.line.length ? this.audio.currentTime : 0) }

  load() {
    if (this.phase === 'loading') return
    this.worker?.terminate()
    this.phase = 'loading'; this.progress = 0; this.failure = ''; this.busy = -1
    const w = this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = ({ data }: MessageEvent<FromWorker>) => this.receive(data)
    w.onerror = (e) => { this.phase = 'failed'; this.failure = e.message || 'Nie udało się uruchomić lektora'; this.changed() }
    this.send({ type: 'load' }); this.changed()
  }
  forget() { this.pause(); this.send({ type: 'forget' }) }
  private send(m: ToWorker) { this.worker?.postMessage(m) }

  private receive(m: FromWorker) {
    const s = this.stats
    if (m.type === 'progress') this.progress = m.total ? m.done / m.total : 0
    else if (m.type === 'net') s.net = m.bytes
    else if (m.type === 'ready') { this.phase = 'ready'; s.load = m.ms / 1000; s.f16 = m.f16; s.gpu = m.gpu; this.feed() }
    else if (m.type === 'clip') {
      this.busy = -1
      if (m.key === this.key) {
        const seconds = m.pcm.length / RATE, speed = seconds / (m.ms / 1000)
        this.clips.set(m.id, m.pcm); this.made++; this.misses = 0
        s.work.push({ t: s.listened, ms: m.ms, seconds })
        this.restUntil = performance.now() + Math.min(20000, seconds * 1000 / GROWTH / this.audio.playbackRate - m.ms)
        s.speeds.push(speed); s.slowest = s.slowest ? Math.min(s.slowest, speed) : speed
        if (this.waiting && this.enough) this.next(this.current)
      }
      this.feed()
    } else if (m.type === 'error') {
      if (s.errors.length < 8) s.errors.push(m.message.slice(0, 160))
      if (m.at === 'load') { this.phase = 'failed'; this.failure = m.message }
      else { this.busy = -1; if (m.key === this.key) this.bad.add(m.id!); if (this.waiting) this.next(this.current); this.feed() }
    } else if (m.type === 'lost') {
      s.lost++; this.phase = 'idle'; this.busy = -1
      if (!document.hidden && ++this.misses >= 3) { this.pause(); this.misses = 0; this.phase = 'failed'; this.failure = 'Karta graficzna nie nadąża z tworzeniem głosu.' }
      else if (!document.hidden) this.load()
    }
    else if (m.type === 'forgotten') { this.worker?.terminate(); this.worker = null; this.phase = 'idle'; this.progress = 0 }
    this.changed()
  }

  /** Requests the next missing piece, the one closest to the listener first. */
  private feed() {
    if (this.phase !== 'ready' || this.busy >= 0 || !this.pieces.length || this.ahead > AHEAD) return
    if (this.ahead >= COMFORT) {
      if (!this.playing) return
      const rest = this.restUntil - performance.now()
      if (rest > 0) { clearTimeout(this.wake); this.wake = window.setTimeout(() => this.feed(), rest); return }
    }
    for (let i = this.current; i < this.pieces.length; i++) if (!this.clips.has(i) && !this.bad.has(i)) {
      this.busy = i
      return this.send({ type: 'speak', id: i, key: this.key, text: this.pieces[i].text, voice: this.voice, steps: this.steps })
    }
  }

  open(pieces: Piece[], voice: Voice, title: string, author: string) {
    this.stop()
    this.key++; this.pieces = pieces; this.voice = voice; this.clips.clear(); this.bad.clear(); this.current = 0
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title, artist: author, artwork: [{ src: '../icon-512.png', sizes: '512x512', type: 'image/png' }] })
    this.feed(); this.changed()
  }

  /** Fewer passes mean less work for the phone. Speech made so far is dropped, so the difference is heard at once. */
  passes(steps: number) {
    const { playing, current } = this
    this.stop(); this.key++; this.steps = steps; this.clips.clear(); this.bad.clear(); this.stats.work = []; this.stats.speeds = []; this.stats.slowest = 0
    this.current = current
    if (playing) this.seek(current); else this.feed()
    this.changed()
  }

  play() {
    const session = (navigator as { audioSession?: { type: string } }).audioSession
    if (session) session.type = 'playback'
    this.playing = true
    if (this.line.length && !this.audio.ended) void this.audio.play().catch(() => {})
    else {
      // A silent clip started inside the tap lets later clips start on their own.
      if (!this.enough) { this.audio.src = this.link(wav([{ pcm: new Int16Array(240), pause: 0.05 }])); void this.audio.play().catch(() => {}) }
      this.asked = performance.now(); this.next(this.current)
    }
    this.changed()
  }
  pause() { this.playing = false; this.waiting = false; this.audio.pause(); this.changed() }
  toggle() { if (this.playing) this.pause(); else this.play() }
  stop() { this.pause(); if (this.line.length) this.heard += this.audio.currentTime; this.line = [] }

  /** Continues from piece i, whether or not it has been generated yet. */
  seek(i: number) {
    i = Math.max(0, Math.min(this.pieces.length - 1, i))
    const at = this.line.find((x) => x.i === i)
    if (at) { this.audio.currentTime = at.from + 0.01; this.current = i; if (!this.playing) this.play(); return this.changed() }
    this.stop(); this.current = i; this.play(); this.feed()
  }
  private jump(by: number) {
    const p = this.pieces[this.current]?.para ?? 0, first = this.pieces.findIndex((x) => x.para === p)
    // Like in a music player: back returns to the start of the paragraph first, then to the previous one.
    const to = by > 0 ? this.pieces.findIndex((x) => x.para === p + 1) : this.current > first ? first : this.pieces.findIndex((x) => x.para === p - 1)
    if (to >= 0) this.seek(to)
  }
  rate(r: number) { this.audio.defaultPlaybackRate = r; this.audio.playbackRate = r; this.audio.preservesPitch = true }

  private link(b: Blob) { if (this.url) URL.revokeObjectURL(this.url); return this.url = URL.createObjectURL(b) }
  /** Plays everything that is ready from piece i on as one clip: the fewer clip changes, the safer the lock screen. */
  private next(i: number) {
    while (this.bad.has(i)) i++
    if (i >= this.pieces.length) { this.line = []; this.current = 0; this.playing = false; this.waiting = false; return this.changed() }
    this.current = i; this.line = []
    if (!this.playing) return
    if (!this.enough) {
      if (!this.waiting && !this.asked) this.stats.stalls++
      this.waiting = true; this.feed(); return this.changed()
    }
    const parts: { pcm: Int16Array; pause: number }[] = []
    let t = 0
    for (let k = i; k < this.pieces.length; k++) {
      const pcm = this.clips.get(k)
      if (!pcm) { if (this.bad.has(k)) continue; break }
      const { pause } = this.pieces[k], d = pcm.length / RATE + Math.round(pause * RATE) / RATE
      this.line.push({ i: k, from: t, to: t += d }); parts.push({ pcm, pause })
    }
    this.waiting = false
    this.audio.src = this.link(wav(parts))
    void this.audio.play().then(() => { if (this.asked) { this.stats.first ||= (performance.now() - this.asked) / 1000; this.asked = 0; this.changed() } }).catch((e) => { if (e?.name === 'NotAllowedError') { this.playing = false; this.changed() } })
    this.feed(); this.changed()
  }
  /** Counts real listening time, without pauses and jumps. */
  private tick() {
    const now = performance.now(), d = (now - this.ticked) / 1000
    this.ticked = now
    if (this.playing && !this.waiting && d < 5) this.stats.listened += d
  }
  /** Moves the marked sentence along with the sound. */
  follow() {
    const t = this.audio.currentTime, at = this.line.find((x) => t < x.to)
    if (!at || at.i === this.current) return
    this.current = at.i
    for (const k of this.clips.keys()) if (k < at.i - 40) this.clips.delete(k)
    this.feed(); this.changed()
  }

  private visibility() {
    if (document.hidden) { if (this.playing) this.away = { t: Date.now(), heard: this.total, made: this.made, ahead: this.ahead }; return }
    const a = this.away
    this.away = null
    if (a && Date.now() - a.t > 5000) this.stats.locks.push({ away: (Date.now() - a.t) / 1000, played: (this.total - a.heard) / this.audio.playbackRate, made: this.made - a.made, ahead: a.ahead })
    if (this.phase === 'idle' && this.stats.lost) this.load()
    this.feed(); this.changed()
  }
}
