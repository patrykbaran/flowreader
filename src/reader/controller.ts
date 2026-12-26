import { changed, db, patch, uid } from '../core/db'
import { chapterEnd, CTX, flushPositions, fraction, healPosition, loadPosition, savePosition, tocIndex, wordsAt, compare } from '../core/position'
import type { Annotation, Book, BookState, Mode, Position, Profile, ReadingSettings } from '../core/types'
import { cleanSettings, diff, saveProfile } from '../data/profiles'
import { speak, speechKey } from '../data/speech'
import { paces, SessionTracker } from '../data/sessions'
import { AutoScroll } from './autoscroll'
import { Content } from './content'
import { PagedView, type Metrics } from './paged'
import { RsvpEngine } from './rsvp'
import { RsvpView } from './rsvpview'
import { ScrollView } from './scroll'
import { speechLanguage } from './speechplan'
import { applyTypography, colors, fullDensity, isDark, layoutKeys } from './typography'
import { VoiceEngine } from './voice'
import { keepAwake } from './wake'

export interface Snapshot {
  ready: boolean
  mode: Mode
  playing: boolean
  ended: boolean
  chrome: boolean
  settings: ReadingSettings
  profile: Profile
  dirty: boolean
  pos: Position
  frac: number
  chapter: string
  /** Minutes left at the reader's real pace. */
  chapterLeft: number
  bookLeft: number
  page: [number, number] | null
  annotations: Annotation[]
  bookmarked: boolean
  selection: { s: number; o: number; end: number; text: string } | null
  context: { before: string; now: string; after: string } | null
  hud: string
  back: Position | null
  /** What the narrator is waiting for, and why it cannot go on. */
  voice: { status: string; failure: string }
}
export interface Hooks { needKey(): void; external(url: string): void; note(html: string, at: Position): void; annotation(a: Annotation): void }

export class ReaderController {
  readonly book: Book
  private host: HTMLElement
  private root: HTMLElement
  private hooks: Hooks
  private content: Content
  private view: PagedView | ScrollView | RsvpView | null = null
  private auto: AutoScroll | null = null
  private rsvp: RsvpEngine | null = null
  private voice: VoiceEngine | null = null
  private language: 'pl' | 'en' | null = null
  /** The sentence being heard. */
  private said: { s: number; o: number; end: number } | null = null
  private touched = 0
  private art = ''
  private snap: Snapshot
  private subs = new Set<() => void>()
  private profiles: Profile[]
  private tracker: SessionTracker | null = null
  private pace: Record<Mode, number>
  private style = new CSSStyleSheet()
  private ink = new CSSStyleSheet()
  private hits: { s: number; o: number; end: number }[] = []
  private flash: { s: number; o: number; end: number } | null = null
  private baseline = 0.05
  private sample = ''
  private perParagraph = 0
  private dead = false
  private hold: { x: number; y: number; wpm: number; was: boolean; moved: '' | 'x' | 'y' } | null = null
  private cleanup: (() => void)[] = []
  private hudTimer = 0
  private resumeTimer = 0
  private resizeTimer = 0
  private opening: Promise<void> = Promise.resolve()

  constructor(root: HTMLElement, host: HTMLElement, book: Book, profiles: Profile[], state: BookState | undefined, defaultProfile: string, hooks: Hooks) {
    this.root = root; this.host = host; this.book = book; this.profiles = profiles; this.hooks = hooks
    this.content = new Content(book)
    this.content.onLive = () => this.paint()
    const id = book.profileId ?? state?.profileId ?? defaultProfile
    const profile = profiles.find((p) => p.id === id) ?? profiles.find((p) => p.id === defaultProfile) ?? profiles[0]
    const same = state?.profileId === profile.id
    const settings = cleanSettings({ ...profile.settings, ...(same ? state!.draft : {}) })
    const mode = same ? state!.mode : profile.settings.mode
    this.pace = { classic: 230, auto: settings.autoWpm, rsvp: settings.rsvpWpm * 0.8, voice: 150 }
    this.snap = {
      ready: false, mode, playing: false, ended: false, chrome: false, settings, profile, dirty: Object.keys(diff(profile.settings, settings)).length > 0, pos: { s: 0, o: 0 }, frac: 0,
      chapter: '', chapterLeft: 0, bookLeft: 0, page: null, annotations: [], bookmarked: false, selection: null, context: null, hud: '', back: null, voice: { status: '', failure: '' },
    }
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, this.style, this.ink]
    this.listen()
  }

  // --- store ---
  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f) } }
  get = () => this.snap
  private set(p: Partial<Snapshot>) { this.snap = { ...this.snap, ...p }; this.subs.forEach((f) => f()) }

  // --- lifecycle ---
  async start(at?: Position) {
    const [saved, d] = await Promise.all([loadPosition(this.book.id), db()])
    const [ann, sessions] = await Promise.all([d.getAllFromIndex('annotations', 'bookId', this.book.id), d.getAll('sessions')])
    if (this.dead) return
    const real = paces(sessions)
    for (const m of ['classic', 'auto', 'rsvp'] as const) if (real[m]) this.pace[m] = real[m]!
    let pos: Position = at ?? { s: 0, o: 0 }
    if (!at && saved) pos = await healPosition(this.book, saved, async (s) => (await this.content.section(s)).text)
    const mid = this.book.sections.reduce((b, x, i, a) => (x.chars > a[b].chars ? i : b), 0)
    const typical = await this.content.section(mid)
    this.sample = typical.text.slice(200, 900)
    this.language = speechLanguage(typical.text.slice(0, 6000), this.book.language)
    this.perParagraph = typical.text.length / Math.max(1, typical.blocks.length)
    this.set({ annotations: ann.sort(compare), pos })
    this.style.replaceSync(this.book.css)
    await this.applySettings(null)
    await this.mount(pos)
    if (this.dead) return
    this.progress(pos)
    this.set({ ready: true })
    void patch('books', this.book.id, (b) => { b.openedAt = Date.now(); if (b.status === 'unread') b.status = 'reading' })
  }
  destroy() {
    this.dead = true
    this.capture()
    this.halt()
    void this.tracker?.save()
    void flushPositions().then(() => this.saveState())
    this.dropView()
    this.content.destroy()
    this.cleanup.forEach((f) => f())
    keepAwake(false)
    for (const h of ['fr-hl', 'fr-hit', 'fr-now', 'fr-say']) CSS.highlights?.delete(h)
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== this.style && x !== this.ink)
    clearTimeout(this.hudTimer); clearTimeout(this.resumeTimer); clearTimeout(this.resizeTimer)
    if (this.art) URL.revokeObjectURL(this.art)
  }
  private async saveState() {
    const { profile, settings, mode } = this.snap
    await (await db()).put('states', { bookId: this.book.id, profileId: profile.id, draft: diff(profile.settings, settings), mode })
  }

  // --- views ---
  private metrics(): Metrics {
    const cs = getComputedStyle(this.root), px = (v: string) => parseFloat(cs.getPropertyValue(v)) || 0
    const s = this.snap.settings
    const paged = this.snap.mode === 'classic' && s.flow === 'paged'
    const side = Math.max(px('padding-left'), px('padding-right'))
    const top = px('padding-top'), bottom = px('padding-bottom')
    return {
      width: this.host.clientWidth, height: this.host.clientHeight, margin: Math.max(s.margin, side ? side + 8 : 0),
      top: top + (paged ? (s.header ? 40 : 22) : 14), bottom: paged ? Math.max(bottom, 10) + (s.footer !== 'none' ? 34 : 14) : Math.max(bottom, 14),
    }
  }
  private anchorFor(m: Metrics) {
    const s = this.snap.settings
    const { mode } = this.snap
    return mode === 'auto' || mode === 'voice' ? Math.round(m.height * (mode === 'auto' && s.focus ? s.focusPos : 0.3)) : m.top + 6
  }
  private own = () => this.snap.settings.font === 'book'
  private dropView() {
    this.auto?.stop(); this.auto = null
    this.rsvp?.destroy(); this.rsvp = null
    this.dropVoice()
    this.view?.destroy(); this.view = null
  }
  private dropVoice() { this.voice?.destroy(); this.voice = null; this.said = null; this.paint() }
  private async mount(p: Position) {
    const { mode, settings } = this.snap
    this.dropVoice()
    const m = this.metrics()
    if (mode === 'rsvp') {
      this.dropView()
      const v = new RsvpView(this.host)
      this.view = v
      v.settings(settings)
      const e: RsvpEngine = new RsvpEngine({
        count: this.book.sections.length, load: (s) => this.content.section(s), settings: () => this.snap.settings,
        onShow: (c) => { v.show(c); if (!this.snap.playing) this.set({ context: e.context() }) },
        onMove: (pos, words, ms) => { this.moved(pos); if (ms) this.tracker?.run(ms, words) },
        onState: (playing, ended) => this.onPlaying(playing, ended),
      })
      this.rsvp = e
      await e.open(p)
    } else {
      const paged = mode === 'classic' && settings.flow === 'paged'
      if (paged) {
        this.dropView()
        const v = new PagedView(this.host, this.content, this.own, (pos, by) => { this.tracker?.page(pos); this.moved(pos); if (by) this.set({ chrome: false }) })
        this.view = v
        await v.open(p, m)
      } else {
        const anchor = this.anchorFor(m)
        if (this.view instanceof ScrollView) { this.auto?.stop(); this.auto = null; this.view.driven = false; this.view.relayout(m, anchor); await this.view.go(p) } else {
          this.dropView()
          const v = new ScrollView(this.host, this.content, this.own, (pos, settled) => this.onScrolled(pos, settled))
          this.view = v
          await v.open(p, m, anchor)
        }
        if (mode === 'voice' && !this.dead) await this.openVoice(p)
        if (mode === 'auto' && !this.dead) {
          const v = this.view as ScrollView
          this.auto = new AutoScroll({
            target: v, adaptive: () => this.snap.settings.autoAdaptive, baseline: () => this.baseline,
            rate: () => (this.snap.settings.autoWpm / 60) * (this.book.chars / Math.max(1, this.book.words)),
            onTick: (pos, ms) => { const w = wordsAt(this.book, pos) - wordsAt(this.book, this.snap.pos); this.tracker?.run(ms, w > 0 && w < 200 ? w : 0); this.moved(pos) },
            onEnd: () => { v.driven = false; v.commit(); this.onPlaying(false, true) },
          })
        }
      }
    }
    if (this.dead) { this.dropView(); return }
    this.newSession()
    this.root.dataset.mode = mode
    this.refreshPage()
  }
  // --- narrator ---
  private async openVoice(p: Position) {
    const e = new VoiceEngine({
      count: this.book.sections.length, load: (s) => this.content.section(s),
      speak: (x) => { const s = this.snap.settings; return speak(this.book.id, x, { language: this.language === 'pl' ? 'pl-PL' : s.english, name: s.voice }) },
      onMove: (x, words) => {
        if (words) this.tracker?.run(0, words)
        const chapter = this.snap.chapter
        this.say(x); this.moved({ s: x.s, o: x.o })
        if (this.snap.chapter !== chapter) void this.cover()
        this.followVoice()
      },
      onTime: (ms) => this.tracker?.run(ms, 0),
      onState: () => {
        const status = !e.playing || !e.waiting ? '' : e.retrying ? 'Brak połączenia, próbuję ponownie…' : 'Przygotowuję głos…', v = this.snap.voice
        if (v.status !== status || v.failure !== e.failure) this.set({ voice: { status, failure: e.failure } })
        if (e.playing !== this.snap.playing || e.ended !== this.snap.ended) this.onPlaying(e.playing, e.ended)
      },
    })
    this.voice = e
    e.rate(this.snap.settings.voiceRate)
    this.set({ voice: { status: '', failure: this.language ? '' : 'Lektor czyta tylko po polsku i po angielsku.' } })
    await e.open(p)
    if (this.voice === e && e.piece) this.say(e.piece)
    void this.cover()
  }
  private say(x: { s: number; o: number; end: number }) { this.said = { s: x.s, o: x.o, end: x.end }; this.paint() }
  /** Lets the reader look around for a moment before the text returns to the voice. */
  private followVoice() {
    const v = this.view, x = this.said
    if (!(v instanceof ScrollView) || !x || document.hidden || Date.now() - this.touched < 4000 || !v.atRest) return
    v.follow({ s: x.s, o: x.o }, x.end, !matchMedia('(prefers-reduced-motion: reduce)').matches)
  }
  /** Title and cover for the lock screen. */
  private async cover() {
    if (!('mediaSession' in navigator)) return
    if (!this.art && this.book.hasCover) {
      const c = await (await db()).get('covers', this.book.id)
      if (c && !this.dead && !this.art) this.art = URL.createObjectURL(new Blob([c.data], { type: c.type }))
    }
    if (!this.voice) return
    const { title, author } = this.book, chapter = this.snap.chapter
    navigator.mediaSession.metadata = new MediaMetadata({ title: chapter || title, artist: chapter ? title : author, album: chapter ? author : '', artwork: [this.art ? { src: this.art } : { src: './icon-512.png', sizes: '512x512', type: 'image/png' }] })
  }
  private newSession() {
    void this.tracker?.save()
    const { mode, settings, pos } = this.snap
    this.tracker = new SessionTracker(this.book, mode, mode === 'rsvp' ? settings.rsvpWpm : settings.autoWpm)
    this.tracker.start(pos)
  }
  /** Runs view changes strictly one after another. */
  private serial(f: () => Promise<void>) { this.opening = this.opening.then(() => (this.dead ? undefined : f())).catch((e) => console.error(e)); return this.opening }

  // --- position ---
  private moved(p: Position) {
    // Reading on from the new place makes the way back irrelevant.
    const from = this.snap.pos, b = this.snap.back
    if (b && Math.abs(wordsAt(this.book, p) - wordsAt(this.book, from)) > 0 && ++this.moves > 3) this.set({ back: null })
    this.set({ pos: p })
    this.progress(p)
    void this.persist(p)
  }
  private async persist(p: Position) {
    const { mode } = this.snap
    const text = (await this.content.section(p.s)).text
    // A newer position may have arrived while the section was loading.
    if (this.snap.pos !== p && !this.dead) return
    savePosition({ bookId: this.book.id, ...p, ctx: text.slice(p.o, p.o + CTX), frac: fraction(this.book, p), mode, at: Date.now() })
  }
  private progress(p: Position) {
    const b = this.book, ti = tocIndex(b, p)
    const s = this.snap.settings, mode = this.snap.mode
    // The narrator says about 1000 characters a minute in both languages.
    const w = wordsAt(b, p), wpm = Math.max(30, mode === 'auto' ? s.autoWpm : mode === 'voice' ? (1000 * s.voiceRate * b.words) / Math.max(1, b.chars) : this.pace[mode])
    const frac = fraction(b, p)
    this.set({ frac, chapter: b.toc[ti]?.title ?? '', chapterLeft: Math.max(0, wordsAt(b, chapterEnd(b, p)) - w) / wpm, bookLeft: Math.max(0, b.words - w) / wpm })
    this.refreshPage()
    if (frac >= 0.997 || this.snap.ended) this.finish()
  }
  private finished = false
  private moves = 0
  private finish() {
    if (this.finished) return
    this.finished = true
    void patch('books', this.book.id, (b) => { if (b.status !== 'finished') { b.status = 'finished'; b.finishedAt = Date.now() } })
  }
  private refreshPage() {
    const v = this.view
    const page = v instanceof PagedView ? v.page : null
    if (v instanceof PagedView && page && page[0] === page[1] - 1 && this.snap.pos.s === this.book.sections.length - 1) this.finish()
    const [a, b] = v instanceof PagedView || v instanceof ScrollView ? (this.snap.playing ? [this.snap.pos, this.snap.pos] : v.visible) : [this.snap.pos, { s: this.snap.pos.s, o: this.snap.pos.o + 1 }]
    this.set({ page, bookmarked: !!this.markIn(a, b) })
  }
  private markIn(a: Position, b: Position) { return this.snap.annotations.find((x) => x.type === 'bookmark' && compare(x, a) >= 0 && (compare(x, b) < 0 || compare(x, a) === 0)) }
  /** Reads the exact position from a running engine before it is replaced. */
  private capture() {
    const v = this.view
    if (this.rsvp?.tokens.length) this.moved(this.rsvp.position)
    else if (this.auto && v instanceof ScrollView && this.snap.playing) { const p = v.tick(); if (p) this.moved(p) }
  }
  private onScrolled(p: Position, settled: boolean) {
    if (this.snap.mode === 'voice') {
      this.touched = Date.now()
      // While the voice speaks, scrolling only looks around. In a pause it picks a new place once the sentence has left the screen.
      const x = this.said, v = this.view
      if (this.snap.playing || !settled || (x && v instanceof ScrollView && v.shows(x, x.end))) return
      this.moved(p)
      void this.serial(async () => { await this.voice?.open(p); if (this.voice?.piece) this.say(this.voice.piece); this.set({ ended: false }) })
      return
    }
    if (this.snap.mode === 'classic') { if (settled) this.tracker?.page(p); if (this.snap.chrome && !settled) this.set({ chrome: false }) }
    this.moved(p)
    if (settled && this.hold === null && this.pendingResume) this.queueResume()
  }

  /** Jumps to a place in the book; `remember` offers a way back. */
  async go(p: Position, remember = true) {
    const last = this.book.sections.length - 1, sec = Math.max(0, Math.min(p.s, last))
    p = { s: sec, o: Math.max(0, Math.min(p.o, this.book.sections[sec].chars - 1)) }
    const from = this.snap.pos
    const playing = this.snap.playing
    this.halt()
    await this.serial(async () => {
      const v = this.view
      this.moves = 0
      this.set({ ended: false, back: remember ? from : null })
      if (this.rsvp) await this.rsvp.open(p)
      else if (v instanceof PagedView || v instanceof ScrollView) await v.go(p)
      if (this.voice) { await this.voice.open(p); if (this.voice.piece) this.say(this.voice.piece) }
      this.tracker?.start(p)
      this.moved(p)
    })
    if (playing) this.play()
  }
  async goBack() { const b = this.snap.back; if (b) await this.go(b, false) }

  // --- modes, profiles, settings ---
  async setMode(mode: Mode) {
    if (mode === this.snap.mode) return
    this.capture(); this.halt()
    await this.serial(async () => {
      const p = this.snap.pos
      const from = this.snap.mode
      this.host.classList.add('swap')
      this.set({ mode, ended: false, chrome: true, context: null })
      await this.mount(p)
      this.moved(p)
      this.host.classList.remove('swap')
      if (from !== 'classic' && mode !== 'rsvp' && mode !== 'voice') this.mark(p)
      this.syncWake()
    })
    void this.saveState()
  }
  /** Briefly marks where reading stopped, so the eye finds the place after a mode change. */
  private mark(p: Position) {
    void this.content.section(p.s).then(({ text }) => {
      // A line can start in the middle of a hyphenated word; mark the whole word.
      let a = p.o
      while (a > 0 && /\S/.test(text[a - 1])) a--
      this.flash = { s: p.s, o: a, end: p.o + Math.max(1, /\S*/.exec(text.slice(p.o))![0].length) }
      this.paint()
      setTimeout(() => { this.flash = null; if (!this.dead) this.paint() }, 1600)
    })
  }
  async setProfile(id: string) {
    const profile = this.profiles.find((p) => p.id === id)
    if (!profile) return
    const old = this.snap.settings
    this.set({ profile, settings: { ...profile.settings }, dirty: false })
    if (profile.settings.mode !== this.snap.mode) { this.set({ settings: { ...profile.settings } }); await this.applySettings(null); await this.setMode(profile.settings.mode) } else await this.applySettings(old)
    void this.saveState()
  }
  setProfiles(ps: Profile[]) {
    this.profiles = ps
    const p = ps.find((x) => x.id === this.snap.profile.id)
    if (p) this.set({ profile: p, dirty: Object.keys(diff(p.settings, this.snap.settings)).length > 0 })
    else void this.setProfile(ps[0].id)
  }
  /** Temporary change: affects this book only until the profile is saved. */
  update(p: Partial<ReadingSettings>) {
    const old = this.snap.settings
    const settings = cleanSettings({ ...old, ...p })
    this.set({ settings, dirty: Object.keys(diff(this.snap.profile.settings, settings)).length > 0 })
    if (p.autoWpm || p.rsvpWpm) this.tracker?.tempo(this.snap.mode === 'rsvp' ? settings.rsvpWpm : settings.autoWpm)
    void this.applySettings(old)
    void this.saveState()
  }
  revert() { this.update({ ...this.snap.profile.settings }) }
  async overwriteProfile() {
    const p = { ...this.snap.profile, settings: { ...this.snap.settings, mode: this.snap.mode } }
    this.set({ profile: p, dirty: false })
    await saveProfile(p)
    void this.saveState()
  }
  /** Values to store when saving the current look as a new profile. */
  get current(): ReadingSettings { return { ...this.snap.settings, mode: this.snap.mode } }

  private relayoutQueued = false
  private async applySettings(old: ReadingSettings | null) {
    const s = this.snap.settings
    const c = applyTypography(this.root, s)
    // Highlight pseudo-elements do not resolve custom properties reliably, so the color is written out.
    this.ink.replaceSync(`::highlight(fr-hl){background-color:${s.accent}59}`)
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', c.bg)
    document.documentElement.style.background = c.bg
    // Panels live outside the reader element and follow its theme.
    document.documentElement.dataset.theme = s.theme === 'sepia' ? 'sepia' : isDark(c.bg) ? (c.bg === '#000000' ? 'black' : 'dark') : 'light'
    if (s.font === 'book') await this.content.loadFonts()
    else if (s.font === 'literata') await document.fonts.load(`${s.weight} 16px "Literata Variable"`, 'aą').catch(() => {})
    if (this.dead) return
    const m = this.metrics()
    this.baseline = fullDensity(s, Math.min(680, m.width - 2 * m.margin), this.sample, this.perParagraph)
    this.syncWake()
    if (!old) return
    if (old.voiceRate !== s.voiceRate) this.voice?.rate(s.voiceRate)
    if (old.voice !== s.voice || old.english !== s.english) this.voice?.revoice()
    if (this.view instanceof RsvpView) {
      this.view.settings(s)
      if (old.rsvpWords !== s.rsvpWords) this.rsvp?.refresh()
      return
    }
    if (!layoutKeys.some((k) => old[k] !== s[k])) return
    if (this.snap.mode === 'classic' && old.flow !== s.flow) { await this.serial(() => this.mount(this.snap.pos)); return }
    // Slider drags produce many changes per frame; one layout per frame is enough.
    if (this.relayoutQueued) return
    this.relayoutQueued = true
    requestAnimationFrame(() => { this.relayoutQueued = false; this.relayout() })
  }
  private relayout() {
    if (this.dead) return
    const m = this.metrics(), v = this.view
    const playing = this.snap.playing
    if (v instanceof ScrollView) { if (playing) this.capture(); v.relayout(m, this.anchorFor(m)) } else if (v instanceof PagedView) v.relayout(m)
    else if (v instanceof RsvpView) v.settings(this.snap.settings)
    this.baseline = fullDensity(this.snap.settings, Math.min(680, m.width - 2 * m.margin), this.sample, this.perParagraph)
    this.refreshPage()
  }

  // --- playback ---
  private pendingResume = false
  play() {
    if (this.snap.mode === 'voice') {
      if (!this.language) return
      if (!speechKey()) { this.hooks.needKey(); return }
      this.touched = 0; this.voice?.play(); return
    }
    if (this.snap.mode === 'rsvp') { this.set({ ended: false }); this.rsvp?.play(); return }
    const v = this.view
    if (!this.auto || !(v instanceof ScrollView) || this.auto.running || v.finished) return
    v.driven = true
    this.auto.start()
    this.onPlaying(true, false)
  }
  halt() {
    this.pendingResume = false; clearTimeout(this.resumeTimer)
    if (this.rsvp?.playing) this.rsvp.pause()
    this.voice?.pause()
    if (this.auto?.running) this.stopAuto()
  }
  private stopAuto() {
    const v = this.view as ScrollView
    this.auto!.stop()
    const p = v.tick()
    v.driven = false; v.commit()
    if (p) this.moved(p)
    this.onPlaying(false, false)
  }
  toggle() { if (this.snap.playing || this.pendingResume) { this.halt(); this.set({ chrome: true }) } else this.play() }
  private onPlaying(playing: boolean, ended: boolean) {
    this.set({ playing, ended, chrome: !playing, context: playing || !this.rsvp ? null : this.rsvp.context() })
    if (!playing) { void this.tracker?.save(); this.refreshPage() }
    if (ended) this.finish()
    this.syncWake()
  }
  private syncWake() {
    const { wake: w, voiceWake } = this.snap.settings
    if (this.snap.mode === 'voice') keepAwake(voiceWake && this.snap.playing)
    else keepAwake(w === 'always' || (w === 'playing' && (this.snap.playing || this.pendingResume)))
  }
  step(dir: 1 | -1, unit: 'word' | 'sentence' | 'para') {
    this.set({ ended: false })
    if (this.voice) { this.touched = 0; void this.voice.step(dir, unit === 'para' ? unit : 'sentence'); return }
    void this.rsvp?.step(dir, unit).then(() => this.set({ context: this.rsvp?.context() ?? null }))
  }
  get speaksEnglish() { return this.language === 'en' }
  get tempoKey(): 'autoWpm' | 'rsvpWpm' | 'voiceRate' { return this.snap.mode === 'rsvp' ? 'rsvpWpm' : this.snap.mode === 'voice' ? 'voiceRate' : 'autoWpm' }
  setTempo(v: number) {
    this.update({ [this.tempoKey]: this.voice ? Math.round(v * 20) / 20 : Math.round(v) })
    if (!this.snap.chrome) this.hud(`${this.snap.settings[this.tempoKey]} sł./min`)
  }
  private hud(t: string) { this.set({ hud: t }); clearTimeout(this.hudTimer); this.hudTimer = window.setTimeout(() => this.set({ hud: '' }), 900) }
  private queueResume() {
    clearTimeout(this.resumeTimer)
    this.resumeTimer = window.setTimeout(() => { if (this.pendingResume && !this.dead) { this.pendingResume = false; this.play() } }, 450)
  }

  // --- input ---
  private listen() {
    const on = <T extends Event>(t: EventTarget, e: string, f: (e: T) => void, o?: AddEventListenerOptions) => { t.addEventListener(e, f as EventListener, o); this.cleanup.push(() => t.removeEventListener(e, f as EventListener, o)) }
    on<PointerEvent>(this.host, 'pointerdown', (e) => {
      if (this.snap.mode === 'voice') this.touched = Date.now()
      if (!e.isPrimary || this.snap.mode === 'classic' || this.snap.mode === 'voice') return
      const was = this.snap.playing || this.pendingResume
      this.hold = { x: e.clientX, y: e.clientY, wpm: this.snap.settings[this.tempoKey], was, moved: '' }
      // A finger on the text stops it at once, exactly like native momentum scrolling.
      if (this.snap.mode === 'auto' && this.auto?.running) {
        clearTimeout(this.resumeTimer)
        this.auto.stop()
        const v = this.view as ScrollView
        v.driven = false; v.commit()
      }
    })
    on<PointerEvent>(this.host, 'pointermove', (e) => {
      const h = this.hold
      if (!h || !e.isPrimary || !e.buttons) return
      const dx = e.clientX - h.x, dy = e.clientY - h.y
      if (!h.moved && Math.hypot(dx, dy) > 9) h.moved = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
      if (h.moved === 'x' && this.snap.settings.swipeSpeed) {
        const t = Math.sign(dx) * Math.max(0, Math.abs(dx) - 9)
        this.update({ [this.tempoKey]: Math.round(h.wpm * (1 + t / 260)) })
        this.hud(`${this.snap.settings[this.tempoKey]} sł./min`)
      }
    })
    const end = () => {
      const h = this.hold
      if (!h) return
      this.hold = null
      if (!h.moved || this.snap.mode !== 'auto') return
      if (h.was) { this.pendingResume = true; if (h.moved === 'x' || (this.view as ScrollView).atRest) this.queueResume() }
    }
    on(this.host, 'pointerup', end)
    // The browser took the gesture over for native scrolling.
    on(this.host, 'pointercancel', () => { if (this.hold) this.hold.moved ||= 'y'; end() })
    on<MouseEvent>(this.host, 'click', (e) => this.tap(e))
    on(document, 'selectionchange', () => this.readSelection())
    on(document, 'visibilitychange', () => { if (document.visibilityState === 'hidden') this.background(); else { this.tracker?.resume(); if (this.snap.playing) this.followVoice() } })
    on(window, 'pagehide', () => this.background())
    const ro = new ResizeObserver(() => { clearTimeout(this.resizeTimer); this.resizeTimer = window.setTimeout(() => { if (this.snap.ready) void this.serial(async () => this.relayout()) }, 60) })
    ro.observe(this.host); this.cleanup.push(() => ro.disconnect())
    const mq = matchMedia('(prefers-color-scheme: dark)')
    on(mq, 'change', () => void this.applySettings(null))
    on<KeyboardEvent>(window, 'keydown', (e) => {
      if ((e.target as HTMLElement).closest?.('input,textarea,[role=dialog]')) return
      if (e.key === 'ArrowRight') { if (this.rsvp || this.voice) this.step(1, 'word'); else this.turn(1) }
      else if (e.key === 'ArrowLeft') { if (this.rsvp || this.voice) this.step(-1, 'word'); else this.turn(-1) }
      else if (e.key === ' ' && this.snap.mode !== 'classic') { e.preventDefault(); this.toggle() }
    })
  }
  private background() {
    this.capture()
    // The narrator is the one mode meant for a locked screen.
    if (!this.voice) this.halt()
    this.tracker?.suspend()
    void this.tracker?.save()
    void flushPositions()
  }
  turn(dir: 1 | -1) {
    const v = this.view
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (v instanceof PagedView) v.turn(dir, !calm)
    else if (v instanceof ScrollView && this.snap.mode === 'classic') v.page(dir, !calm)
  }
  private tap(e: MouseEvent) {
    const sel = getSelection()
    if (sel && !sel.isCollapsed) return
    if (this.snap.selection) { this.set({ selection: null }); return }
    const a = (e.target as HTMLElement).closest?.<HTMLElement>('a[data-goto],a[data-ext]')
    if (a) { e.preventDefault(); void this.link(a); return }
    if (this.voice) { this.tapVoice(e); return }
    if (this.snap.mode !== 'classic') { this.tapPlay(); return }
    const hit = this.offsetAt(e.clientX, e.clientY)
    const note = hit && this.snap.annotations.find((x) => x.type === 'highlight' && x.s === hit.s && hit.o >= x.o && hit.o < x.end)
    if (note) { this.hooks.annotation(note); return }
    const x = e.clientX / this.host.clientWidth
    if (this.snap.settings.tapTurn && this.snap.settings.flow === 'paged' && !this.snap.chrome && (x < 0.24 || x > 0.76)) this.turn(x < 0.5 ? -1 : 1)
    else this.set({ chrome: !this.snap.chrome })
  }
  /** A tap stops the voice; the next one starts it from the sentence under the finger. */
  private tapVoice(e: MouseEvent) {
    const v = this.voice!, at = this.snap.playing ? null : this.offsetAt(e.clientX, e.clientY)
    if (!at || !this.language || !speechKey()) { this.toggle(); return }
    const i = v.find(at)
    if (i >= 0) { if (i !== v.index) v.seek(i); this.play() } else {
      // The sound has to start inside the tap; the place follows a moment later.
      v.prime()
      void this.serial(async () => { await v.open(at); if (v.piece) this.say(v.piece); this.play() })
    }
    try { localStorage.setItem('lektor-dotyk', '1') } catch { /* the hint stays */ }
  }
  private tapPlay() {
    // pointerdown already stopped autoscroll; the tap decides whether it stays stopped.
    if (this.snap.mode === 'auto' && this.snap.playing && !this.auto?.running) { const p = (this.view as ScrollView).tick(); if (p) this.moved(p); this.onPlaying(false, false) } else this.toggle()
  }
  private offsetAt(x: number, y: number): Position | null {
    const r = document.caretRangeFromPoint?.(x, y)
    if (!r) return null
    for (const d of this.content.live) if (d.el.contains(r.startContainer)) { const o = d.offsetOf(r.startContainer, r.startOffset); return o === null ? null : { s: d.i, o } }
    return null
  }
  private async link(a: HTMLElement) {
    if (a.dataset.ext) { this.hooks.external(a.dataset.ext); return }
    const [s, o] = a.dataset.goto!.split(':').map(Number)
    const small = /noteref/.test(a.dataset.type ?? '') || !!a.querySelector('sup') || !!a.closest('sup') || /^\W*[\d*†‡]{1,4}\W*$/.test(a.textContent ?? '')
    if (small) {
      // Footnotes open in place: show the target paragraph instead of leaving the page.
      const sec = await this.content.section(s)
      const next = sec.blocks.find((b, i) => b > o && (sec.kinds[i] !== 'b')) ?? sec.text.length
      const text = sec.text.slice(o, next).trim()
      if (text.length > 1) { if (this.snap.playing) this.halt(); this.hooks.note(text.slice(0, 4000), { s, o }); return }
    }
    void this.go({ s, o })
  }

  // --- selection, annotations, search hits ---
  private readSelection() {
    const sel = getSelection()
    if (!sel || sel.isCollapsed || !sel.rangeCount) { if (this.snap.selection) setTimeout(() => { if (getSelection()?.isCollapsed) this.set({ selection: null }) }, 150); return }
    const r = sel.getRangeAt(0)
    if (!this.host.contains(r.commonAncestorContainer)) return
    let a: Position | null = null, b: Position | null = null
    for (const d of this.content.live) {
      if (d.el.contains(r.startContainer)) { const o = d.offsetOf(r.startContainer, r.startOffset); if (o !== null) a = { s: d.i, o } }
      if (d.el.contains(r.endContainer)) { const o = d.offsetOf(r.endContainer, r.endOffset); if (o !== null) b = { s: d.i, o } }
    }
    if (!a) return
    const end = b && b.s === a.s ? b.o : this.book.sections[a.s].chars
    if (end > a.o) this.set({ selection: { ...a, end, text: sel.toString().replace(/\s+/g, ' ').trim() } })
  }
  async highlight(): Promise<Annotation | null> {
    const x = this.snap.selection
    if (!x) return null
    const a: Annotation = { id: uid(), bookId: this.book.id, type: 'highlight', s: x.s, o: x.o, end: x.end, text: x.text.slice(0, 2000), note: '', createdAt: Date.now() }
    getSelection()?.removeAllRanges()
    this.set({ selection: null })
    await this.putAnnotation(a)
    return a
  }
  async putAnnotation(a: Annotation) {
    await (await db()).put('annotations', a)
    this.set({ annotations: [...this.snap.annotations.filter((x) => x.id !== a.id), a].sort(compare) })
    changed('annotations'); this.paint(); this.refreshPage()
  }
  async removeAnnotation(id: string) {
    await (await db()).delete('annotations', id)
    this.set({ annotations: this.snap.annotations.filter((x) => x.id !== id) })
    changed('annotations'); this.paint(); this.refreshPage()
  }
  async toggleBookmark() {
    const v = this.view, p = this.snap.pos
    const [a, b] = v instanceof PagedView || v instanceof ScrollView ? v.visible : [p, { s: p.s, o: p.o + 1 }]
    const old = this.markIn(a, b)
    if (old) return this.removeAnnotation(old.id)
    const text = (await this.content.section(p.s)).text.slice(p.o, p.o + 120).trim()
    await this.putAnnotation({ id: uid(), bookId: this.book.id, type: 'bookmark', s: p.s, o: p.o, end: p.o, text, note: '', createdAt: Date.now() })
  }
  showHit(h: { s: number; o: number; end: number } | null) { this.hits = h ? [h] : []; this.paint(); if (h) this.visit({ s: h.s, o: h.o }) }
  /** A jump chosen from a list: the bars step aside so they do not cover the place. */
  visit(p: Position) { this.set({ chrome: false }); void this.go(p) }
  sectionText = async (s: number) => (await this.content.section(s)).text

  private paintQueued = false
  private marks = new Map<string, Highlight>()
  /** CSS Custom Highlights paint over the text without touching the DOM, so offsets stay valid. */
  private paint() {
    if (this.paintQueued || !CSS.highlights) return
    this.paintQueued = true
    queueMicrotask(() => {
      this.paintQueued = false
      if (this.dead) return
      const set = (name: string, list: { s: number; o: number; end: number }[]) => {
        const rs: AbstractRange[] = []
        for (const d of this.content.live) for (const a of list) if (a.s === d.i && a.end > a.o) { const r = d.range(a.o, a.end); if (r) rs.push(r) }
        // Emptying the same object is the only change after which iOS repaints the old place;
        // a replaced or deleted highlight stays on screen.
        let h = this.marks.get(name)
        if (!h) { this.marks.set(name, h = new Highlight()); CSS.highlights.set(name, h) }
        h.clear()
        for (const r of rs) h.add(r)
      }
      set('fr-hl', this.snap.annotations.filter((a) => a.type === 'highlight'))
      set('fr-say', this.said ? [this.said] : [])
      set('fr-hit', this.hits)
      set('fr-now', this.flash ? [this.flash] : [])
    })
  }
  get color() { return colors(this.snap.settings) }
}
