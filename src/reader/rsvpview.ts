import type { ReadingSettings } from '../core/types'
import { fontOf } from './typography'
import { pivot, type Token } from './tokens'

/** Shows words so that the pivot letter always sits on the same vertical line, whatever the word length. */
export class RsvpView {
  readonly el: HTMLElement
  private word: HTMLElement
  private parts: HTMLElement[]
  private ctx = document.createElement('canvas').getContext('2d')!
  private size = 40
  private chunk: Token[] = []
  private s!: ReadingSettings
  constructor(host: HTMLElement) {
    this.el = document.createElement('div'); this.el.className = 'rsvp'
    this.el.innerHTML = '<div class="rsvp-stage"><i class="rsvp-tick"></i><div class="rsvp-word" aria-live="off"><span class="rsvp-p"><span class="rsvp-a"></span><span class="rsvp-c"></span><span class="rsvp-b"></span></span></div><i class="rsvp-tick"></i></div>'
    this.word = this.el.querySelector('.rsvp-word')!
    this.parts = [...this.word.firstElementChild!.children] as HTMLElement[]
    host.append(this.el)
  }
  settings(s: ReadingSettings) {
    this.s = s; this.size = s.rsvpSize
    this.ctx.font = `${s.weight} 100px ${fontOf(s.font).css}`
    this.el.dataset.guides = String(s.guides)
    this.el.style.setProperty('--w-size', s.rsvpSize + 'px')
    if (this.chunk.length) this.show(this.chunk)
  }
  show(chunk: Token[]) {
    this.chunk = chunk
    const [a, p, b] = pivot(chunk.map((t) => t.t).join('\u00a0'))
    this.parts[0].textContent = a; this.parts[1].textContent = p; this.parts[2].textContent = b
    // Very long words shrink instead of leaving the screen.
    const w = (t: string) => (this.ctx.measureText(t).width / 100) * this.size * 1.03 + t.length * this.s.letter * this.size
    const half = w(p) / 2, W = this.el.clientWidth
    const k = Math.min(1, (W * 0.38 - 14) / (w(a) + half), (W * 0.62 - 14) / (w(b) + half))
    this.word.style.fontSize = k < 1 ? this.size * k + 'px' : ''
  }
  destroy() { this.el.remove() }
}
