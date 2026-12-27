import type { Position, StoredSection } from '../core/types'
import { speechPlan, type Piece } from './speechplan'
import { RATE, wav } from './wav'

/** Seconds of speech prepared ahead: enough for a tunnel or a lift. */
const AHEAD = 300
const PARALLEL = 3

export interface VoiceOptions {
  count: number
  load(s: number): Promise<StoredSection>
  speak(p: Piece): Promise<Int16Array>
  /** Another sentence is current; `words` were just heard to the end. */
  onMove(p: Piece, words: number): void
  onTime(ms: number): void
  onState(): void
}

/** Prepares speech sentence by sentence and plays it through one media element, which iOS keeps alive on the lock screen. */
export class VoiceEngine {
  readonly audio = document.createElement('audio')
  playing = false
  ended = false
  /** Playing, but the next sentence is not ready yet. */
  waiting = false
  /** The last attempt failed and another one is planned. */
  retrying = false
  /** Why nothing can be played until the user acts; empty when all is well. */
  failure = ''
  private o: VoiceOptions
  private pieces: Piece[] = []
  private i = 0
  /** Last section whose sentences are in `pieces`. */
  private last = 0
  private more: Promise<void> | null = null
  private clips = new Map<number, Int16Array>()
  private bad = new Set<number>()
  private busy = new Set<number>()
  private line: { i: number; from: number; to: number }[] = []
  private url = ''
  /** Raised whenever the queue is replaced, so late answers for the old one are ignored. */
  private run = 0
  private tries = 0
  private timer = 0
  private ticked = 0
  private raf = 0
  private dead = false
  private online = () => { if (this.retrying) this.again() }

  constructor(o: VoiceOptions) {
    this.o = o
    const a = this.audio
    a.preload = 'auto'; a.setAttribute('playsinline', ''); document.body.append(a)
    a.addEventListener('ended', () => { if (this.line.length) { const l = this.line[this.line.length - 1].i; this.next(l + 1, this.words(this.i, l + 1)) } })
    a.addEventListener('timeupdate', () => { this.tick(); this.follow() })
    // Pausing from the lock screen or by another app arrives here without a tap on the page.
    a.addEventListener('pause', () => { if (a.paused && !a.ended && this.playing && !this.waiting && this.line.length) { this.playing = false; this.o.onState() } })
    a.addEventListener('play', () => { if (!a.paused && this.line.length && !this.playing) { this.playing = true; this.feed(); this.watch(); this.o.onState() } })
    addEventListener('online', this.online)
    const ms = navigator.mediaSession
    ms?.setActionHandler('play', () => this.play()); ms?.setActionHandler('pause', () => this.pause())
    ms?.setActionHandler('nexttrack', () => void this.step(1, 'para')); ms?.setActionHandler('previoustrack', () => void this.step(-1, 'para'))
  }
  destroy() {
    this.clear(); this.dead = true
    removeEventListener('online', this.online)
    this.audio.removeAttribute('src'); this.audio.load(); this.audio.remove()
    if (this.url) URL.revokeObjectURL(this.url)
    const ms = navigator.mediaSession
    if (ms) { for (const x of ['play', 'pause', 'nexttrack', 'previoustrack'] as const) ms.setActionHandler(x, null); ms.metadata = null }
    const session = (navigator as { audioSession?: { type: string } }).audioSession
    if (session) session.type = 'auto'
  }

  get index() { return this.i }
  get piece(): Piece | undefined { return this.pieces[this.i] }
  private words(a: number, b: number) { return this.pieces.slice(a, Math.max(a, b)).reduce((n, p) => n + p.words, 0) }
  private seconds(i: number) { return (this.clips.get(i)?.length ?? 0) / RATE }
  /** Seconds of ready speech after the current sentence. */
  get ahead() {
    let s = 0
    for (let i = this.i + 1; i < this.pieces.length; i++) { if (this.bad.has(i)) continue; if (!this.clips.has(i)) break; s += this.seconds(i) + this.pieces[i].pause }
    return s
  }
  private get final() { return this.last + 1 >= this.o.count }
  private settled(i: number) { return i >= this.pieces.length ? this.final : this.clips.has(i) || this.bad.has(i) }

  /** Forgets the sound but not the place. */
  private clear() {
    this.run++; this.silence()
    this.clips.clear(); this.bad.clear(); this.busy.clear(); this.more = null
    clearTimeout(this.timer); this.retrying = false; this.tries = 0; this.failure = ''; this.ended = false
  }
  private silence() { this.playing = false; this.waiting = false; this.line = []; this.audio.pause() }

  /** Makes the sentence that contains p current, without starting to speak. */
  async open(p: Position) {
    this.clear()
    const run = this.run
    let s = p.s, ps = speechPlan(s, await this.o.load(s)), i = ps.findIndex((x) => x.end > p.o)
    while (i < 0 && s + 1 < this.o.count) { ps = speechPlan(++s, await this.o.load(s)); if (ps.length) i = 0 }
    if (this.dead || run !== this.run) return
    this.pieces = ps; this.last = s; this.i = i < 0 ? Math.max(0, ps.length - 1) : i
    if (!ps.length) this.ended = true
  }
  /** The voice changed: the same place, new sound. */
  revoice() { const { playing } = this; this.clear(); if (playing) this.play(); this.o.onState() }
  /** Index of the sentence at p, if it is already in the queue. */
  find(p: Position) { return this.pieces.findIndex((x) => x.s === p.s && x.end > p.o) }

  private extend() {
    if (this.more || this.final) return
    const run = this.run
    this.more = this.o.load(this.last + 1).then((sec) => {
      if (this.dead || run !== this.run) return
      this.more = null; this.last++
      this.pieces.push(...speechPlan(this.last, sec))
      this.wake()
    }).catch((e: Error & { kind?: string }) => {
      if (this.dead || run !== this.run) return
      this.more = null
      if (e.kind === 'fatal') { this.failure = e.message; if (this.waiting) this.silence(); this.o.onState() } else this.later()
    })
  }
  /** Prepares the missing sentences closest to the listener first, and only while listening. */
  private feed() {
    if (!this.playing || this.failure || this.retrying) return
    let s = 0, i = this.i
    for (; i < this.pieces.length && this.busy.size < PARALLEL && s < AHEAD; i++) {
      if (this.clips.has(i)) s += this.seconds(i) + this.pieces[i].pause
      else if (!this.bad.has(i)) { s += this.pieces[i].text.length / 16; if (!this.busy.has(i)) void this.prepare(i) }
    }
    if (i >= this.pieces.length && s < AHEAD) this.extend()
  }
  private async prepare(i: number) {
    const run = this.run
    this.busy.add(i)
    try {
      const pcm = await this.o.speak(this.pieces[i])
      if (this.dead || run !== this.run) return
      this.clips.set(i, pcm); this.tries = 0
    } catch (e) {
      if (this.dead || run !== this.run) return
      const kind = (e as { kind?: string }).kind
      if (kind === 'fatal') this.failure = (e as Error).message
      else if (kind === 'later') this.later(); else this.bad.add(i)
    }
    this.busy.delete(i)
    // What is already prepared is still played before a failure stops the voice.
    if (this.failure && this.playing && (this.waiting || this.audio.paused)) { this.silence(); this.o.onState(); return }
    this.wake()
  }
  private wake() {
    if (this.waiting && this.settled(this.i) && this.settled(this.i + 1)) this.next(this.i, 0)
    this.feed(); this.o.onState()
  }
  private later() {
    if (this.retrying) return
    this.retrying = true; this.timer = window.setTimeout(() => this.again(), Math.min(30, 2 ** this.tries++) * 1000)
  }
  private again() { clearTimeout(this.timer); this.retrying = false; this.feed(); this.o.onState() }

  play() {
    if (this.playing || this.dead || !this.pieces.length) return
    const session = (navigator as { audioSession?: { type: string } }).audioSession
    if (session) session.type = 'playback'
    this.playing = true; this.failure = ''; this.ended = false
    if (this.retrying) this.again()
    if (this.line.length && !this.audio.ended) void this.audio.play().catch(() => {})
    else { if (!this.clips.has(this.i)) this.prime(); this.next(this.i, 0) }
    this.feed(); this.watch(); this.o.onState()
  }
  /** A silent clip started inside the tap lets later clips start on their own. */
  prime() {
    this.line = []
    this.audio.src = this.link(wav([{ pcm: new Int16Array(240), pause: 0.05 }])); void this.audio.play().catch(() => {})
  }
  pause() { if (!this.playing) return; this.playing = false; this.waiting = false; this.audio.pause(); this.o.onState() }
  rate(r: number) { this.audio.defaultPlaybackRate = r; this.audio.playbackRate = r; this.audio.preservesPitch = true }

  /** Moves to sentence i. Keeps speaking if it was speaking. */
  seek(i: number) {
    const at = this.playing ? this.line.find((x) => x.i === i) : undefined
    this.i = i; this.ended = false
    if (at) this.audio.currentTime = at.from + 0.01
    else { const { playing } = this; this.silence(); if (playing) this.play() }
    this.o.onMove(this.pieces[i], 0); this.feed(); this.o.onState()
  }
  async step(dir: 1 | -1, unit: 'sentence' | 'para') {
    const ps = this.pieces
    if (!ps.length) return
    const at = this.line.find((x) => x.i === this.i), into = at ? this.audio.currentTime - at.from : 0
    let i = this.i
    if (dir > 0) { i++; while (unit === 'para' && i < ps.length && !ps[i].para) i++ } else {
      // Like in a music player: back restarts the current unit first, then goes to the previous one.
      while (unit === 'para' && i > 0 && !ps[i].para) i--
      if (i === this.i && into < 2) { i--; while (unit === 'para' && i > 0 && !ps[i].para) i-- }
    }
    if (i >= 0 && i < ps.length) return this.seek(i)
    // Beyond what is loaded: a neighbouring section.
    const { playing } = this, run = this.run
    for (let s = dir > 0 ? this.last + 1 : ps[0].s - 1; s >= 0 && s < this.o.count; s += dir) {
      const q = speechPlan(s, await this.o.load(s))
      if (this.dead || run !== this.run) return
      if (!q.length) continue
      let k = dir > 0 ? 0 : q.length - 1
      while (dir < 0 && unit === 'para' && k > 0 && !q[k].para) k--
      await this.open({ s, o: q[k].o })
      if (this.dead || !this.piece) return
      this.o.onMove(this.piece, 0)
      if (playing) this.play(); else this.o.onState()
      return
    }
    if (dir < 0) this.seek(0)
  }

  private link(b: Blob) { if (this.url) URL.revokeObjectURL(this.url); return (this.url = URL.createObjectURL(b)) }
  /** Plays everything that is ready from sentence i on as one clip: the fewer clip changes, the safer the lock screen. */
  private next(i: number, words: number) {
    while (this.bad.has(i)) i++
    if (i >= this.pieces.length && this.final) {
      this.silence(); this.i = Math.max(0, this.pieces.length - 1); this.ended = true
      const p = this.pieces[this.i]
      this.o.onMove({ ...p, o: p.end }, words); this.o.onState()
      return
    }
    const moved = i !== this.i
    this.i = i; this.line = []
    if (!this.clips.has(i)) {
      if (this.failure) this.silence(); else this.waiting = true
      if (this.pieces[i] && moved) this.o.onMove(this.pieces[i], words)
      this.feed(); this.o.onState()
      return
    }
    const parts: { pcm: Int16Array; pause: number }[] = []
    let t = 0
    for (let k = i; k < this.pieces.length; k++) {
      const pcm = this.clips.get(k)
      if (!pcm) { if (this.bad.has(k)) continue; break }
      const { pause } = this.pieces[k], d = pcm.length / RATE + Math.round(pause * RATE) / RATE
      this.line.push({ i: k, from: t, to: (t += d) }); parts.push({ pcm, pause })
    }
    this.waiting = false
    this.audio.src = this.link(wav(parts))
    void this.audio.play().catch((e) => { if (e?.name === 'NotAllowedError') { this.silence(); this.o.onState() } })
    this.o.onMove(this.pieces[i], words)
    this.feed(); this.o.onState()
  }
  /** Real listening time, without pauses and jumps. */
  private tick() {
    const now = performance.now(), d = now - this.ticked
    this.ticked = now
    if (this.playing && !this.waiting && this.line.length && d < 5000) this.o.onTime(d)
  }
  private follow() {
    const t = this.audio.currentTime, at = this.line.find((x) => t < x.to)
    if (!at || at.i === this.i) return
    const words = this.words(this.i, at.i)
    this.i = at.i
    for (const k of this.clips.keys()) if (k < at.i - 20) this.clips.delete(k)
    this.o.onMove(this.pieces[at.i], words); this.feed()
  }
  /** On screen the marked sentence changes with the frame; `timeupdate` alone would lag by up to ¼ s. */
  private watch() {
    cancelAnimationFrame(this.raf); this.ticked = performance.now()
    const f = () => { if (!this.playing || this.dead) return; this.follow(); this.raf = requestAnimationFrame(f) }
    this.raf = requestAnimationFrame(f)
  }
}
