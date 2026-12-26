import { speak, SpeechError, type Voice } from './cloud.ts'
import type { Piece } from './plan.ts'
import { RATE, wav } from './wav.ts'

/** Seconds of speech fetched ahead: enough for a tunnel or a lift, little enough not to waste characters on text nobody hears. */
const AHEAD = 300
const PARALLEL = 3
export interface Lock { away: number; played: number; made: number; ahead: number }
export interface Stats { listened: number; first: number; waits: number[]; bytes: number; stalls: number; locks: Lock[]; pauses: string[]; errors: string[] }

/** Fetches speech sentence by sentence and plays it through one media element, which iOS keeps alive on the lock screen. */
export class Player {
  readonly audio = document.createElement('audio')
  key = ''
  playing = false
  waiting = false
  /** Why nothing can be played until the user acts; empty when all is well. */
  failure = ''
  /** The last attempt failed and another one is planned. */
  retrying = false
  current = 0
  stats: Stats = { listened: 0, first: 0, waits: [], bytes: 0, stalls: 0, locks: [], pauses: [], errors: [] }
  private pieces: Piece[] = []
  private voice!: Voice
  private clips = new Map<number, Int16Array>()
  private bad = new Set<number>()
  private busy = new Map<number, AbortController>()
  private line: { i: number; from: number; to: number }[] = []
  private url = ''
  private asked = 0
  private heard = 0
  private made = 0
  private ticked = 0
  private tries = 0
  private timer = 0
  private away: { t: number; heard: number; made: number; ahead: number } | null = null

  constructor(private changed: () => void) {
    const a = this.audio
    a.preload = 'auto'; a.setAttribute('playsinline', ''); document.body.append(a)
    a.addEventListener('ended', () => { if (this.line.length) { this.heard += a.duration || 0; this.next(this.line.at(-1)!.i + 1) } })
    a.addEventListener('timeupdate', () => { this.tick(); this.follow() })
    // Pausing from the lock screen or by another app arrives here without a tap on the page.
    a.addEventListener('pause', () => {
      if (a.ended || !this.playing || this.waiting || !this.line.length) return
      this.playing = false; this.stats.pauses.push(document.hidden ? 'przy zablokowanym ekranie' : 'przy odblokowanym ekranie'); this.changed()
    })
    a.addEventListener('play', () => { if (this.line.length && !this.playing) { this.playing = true; this.feed(); this.changed() } })
    document.addEventListener('visibilitychange', () => this.visibility())
    addEventListener('online', () => { if (this.retrying) this.again() })
    const ms = navigator.mediaSession
    ms?.setActionHandler('play', () => this.play()); ms?.setActionHandler('pause', () => this.pause())
    ms?.setActionHandler('nexttrack', () => this.jump(1)); ms?.setActionHandler('previoustrack', () => this.jump(-1))
  }

  private seconds(i: number) { return (this.clips.get(i)?.length ?? 0) / RATE }
  /** Seconds of ready speech after the point being heard. */
  get ahead() {
    let s = 0
    for (let i = this.current + 1; i < this.pieces.length; i++) { if (this.bad.has(i)) continue; if (!this.clips.has(i)) break; s += this.seconds(i) + this.pieces[i].pause }
    return s
  }
  private get total() { return this.heard + (this.line.length ? this.audio.currentTime : 0) }
  private settled(i: number) { return i >= this.pieces.length || this.clips.has(i) || this.bad.has(i) }

  /** Requests the missing pieces closest to the listener first, and only while listening. */
  private feed() {
    if (!this.playing || this.failure || this.retrying || !this.key) return
    let s = 0
    for (let i = this.current; i < this.pieces.length && this.busy.size < PARALLEL && s < AHEAD; i++) {
      if (this.clips.has(i)) s += this.seconds(i) + this.pieces[i].pause
      else if (!this.bad.has(i)) { s += this.pieces[i].text.length / 16; if (!this.busy.has(i)) void this.fetch(i) }
    }
  }
  private async fetch(i: number) {
    const stop = new AbortController(), t = performance.now(), s = this.stats
    this.busy.set(i, stop)
    try {
      const { pcm, bytes } = await speak(this.pieces[i].text.trim(), this.voice, this.key, stop.signal)
      if (stop.signal.aborted) return
      this.busy.delete(i); this.clips.set(i, pcm); this.made++; this.tries = 0; s.bytes += bytes; s.waits.push(performance.now() - t)
    } catch (e) {
      if (stop.signal.aborted) return
      this.busy.delete(i)
      const kind = e instanceof SpeechError ? e.kind : 'bad', message = e instanceof Error ? e.message : String(e)
      if (s.errors.at(-1) !== message && s.errors.length < 8) s.errors.push(message)
      if (kind === 'fatal') { this.cancel(); this.failure = message; if (this.waiting || this.audio.paused) this.pause() }
      else if (kind === 'later') { if (!this.retrying) { this.retrying = true; this.timer = window.setTimeout(() => this.again(), Math.min(30, 2 ** this.tries++) * 1000) } }
      else this.bad.add(i)
    }
    if (this.waiting && this.settled(this.current) && this.settled(this.current + 1)) this.next(this.current)
    this.feed(); this.changed()
  }
  private again() { clearTimeout(this.timer); this.retrying = false; this.feed(); this.changed() }
  private cancel() { for (const c of this.busy.values()) c.abort(); this.busy.clear(); clearTimeout(this.timer); this.retrying = false; this.tries = 0 }

  open(pieces: Piece[], voice: Voice, title: string, author: string) {
    this.stop(); this.cancel()
    this.pieces = pieces; this.voice = voice; this.clips.clear(); this.bad.clear(); this.current = 0; this.failure = ''
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title, artist: author, artwork: [{ src: '../icon-512.png', sizes: '512x512', type: 'image/png' }] })
    this.changed()
  }
  /** Another voice from the same sentence on, so voices can be compared. */
  speaker(voice: Voice) {
    const { playing, current } = this
    this.stop(); this.cancel(); this.voice = voice; this.clips.clear(); this.bad.clear(); this.current = current; this.failure = ''
    if (playing) this.play()
    this.changed()
  }

  play() {
    if (!this.key) return
    const session = (navigator as { audioSession?: { type: string } }).audioSession
    if (session) session.type = 'playback'
    this.playing = true; this.failure = ''; if (this.retrying) this.again()
    if (this.line.length && !this.audio.ended) void this.audio.play().catch(() => {})
    else {
      // A silent clip started inside the tap lets later clips start on their own.
      if (!this.clips.has(this.current)) { this.audio.src = this.link(wav([{ pcm: new Int16Array(240), pause: 0.05 }])); void this.audio.play().catch(() => {}) }
      this.asked = performance.now(); this.next(this.current)
    }
    this.feed(); this.changed()
  }
  pause() { this.playing = false; this.waiting = false; this.audio.pause(); this.changed() }
  toggle() { if (this.playing) this.pause(); else this.play() }
  private stop() { this.pause(); if (this.line.length) this.heard += this.audio.currentTime; this.line = [] }

  /** Continues from piece i, whether or not it is ready. */
  seek(i: number) {
    i = Math.max(0, Math.min(this.pieces.length - 1, i))
    const at = this.line.find((x) => x.i === i)
    if (at) { this.audio.currentTime = at.from + 0.01; this.current = i; if (!this.playing) this.play(); this.feed(); return this.changed() }
    this.stop()
    for (const [k, c] of this.busy) if (k < i || k > i + 40) { c.abort(); this.busy.delete(k) }
    this.current = i; this.play()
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
    if (!this.clips.has(i)) {
      if (this.failure) { this.playing = false; this.waiting = false; return this.changed() }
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
    void this.audio.play().then(() => { if (this.asked) { this.stats.first ||= (performance.now() - this.asked) / 1000; this.asked = 0; this.changed() } }).catch((e) => { if (e?.name === 'NotAllowedError') { this.playing = false; this.stats.pauses.push('odmowa odtwarzania'); this.changed() } })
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
    this.feed(); this.changed()
  }
}
