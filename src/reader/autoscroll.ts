import type { Position } from '../core/types'
import { realClock, type Clock } from './rsvp'

export interface AutoTarget {
  advance(dy: number): boolean
  tick(): Position | null
  density(): number | null
  readonly finished: boolean
}
export interface AutoOptions {
  target: AutoTarget
  /** Characters per second for the chosen tempo. */
  rate(): number
  adaptive(): boolean
  /** Characters per pixel of a page full of text with the current typography. */
  baseline(): number
  onTick(p: Position, ms: number): void
  onEnd(): void
  clock?: Clock
}

/**
 * Time-based autoscroll. Displacement is speed × real frame time, so a late frame is made up for instead of
 * slowing the text down; tempo changes ease in over ~¼ s so they never look like a jump.
 */
export class AutoScroll {
  running = false
  speed = 0
  private o: AutoOptions
  private clock: Clock
  private raf = 0
  private last = 0
  private since = 0
  private factor = 1
  constructor(o: AutoOptions) { this.o = o; this.clock = o.clock ?? realClock }

  start() {
    if (this.running) return
    this.running = true
    this.speed = 0; this.last = 0; this.since = 0
    this.adapt()
    this.raf = this.clock.frame(this.frame)
  }
  stop() { this.running = false; this.clock.cancel(this.raf) }

  /** Tempo in px/s before easing. */
  get goal() { return (this.o.rate() / this.o.baseline()) * this.factor }
  private adapt() {
    if (!this.o.adaptive()) { this.factor = 1; return }
    const d = this.o.target.density()
    // Sparse text (dialog, verse, pictures) passes faster, dense text a little slower.
    if (d !== null) this.factor = Math.min(1.8, Math.max(0.8, this.o.baseline() / Math.max(d, 1e-3)))
  }
  private frame = (t: number) => {
    if (!this.running) return
    this.raf = this.clock.frame(this.frame)
    if (!this.last) { this.last = t; return }
    const dt = Math.min(100, t - this.last)
    this.last = t
    const k = 1 - Math.exp(-dt / (this.o.adaptive() ? 450 : 220))
    this.speed += (this.goal - this.speed) * k
    this.o.target.advance((this.speed * dt) / 1000)
    this.since += dt
    if (this.since >= 400) {
      const ms = this.since
      this.since = 0
      const p = this.o.target.tick()
      this.adapt()
      if (p) this.o.onTick(p, ms)
      if (this.o.target.finished) { this.stop(); this.o.onEnd() }
    }
  }
}
