/** Watches how evenly the screen is refreshed while text moves. Keeps the last three minutes. */
export class Meter {
  private gaps: number[] = []
  private last = 0
  private raf = 0
  private from = 0
  start() {
    this.stop(); this.last = 0
    // The first half second belongs to the start itself.
    this.from = performance.now() + 500
    const f = (t: number) => {
      this.raf = requestAnimationFrame(f)
      if (t < this.from) return
      if (this.last) { this.gaps.push(t - this.last); if (this.gaps.length > 11_000) this.gaps.splice(0, 1000) }
      this.last = t
    }
    this.raf = requestAnimationFrame(f)
  }
  stop() { cancelAnimationFrame(this.raf) }
  get result() {
    const g = [...this.gaps].sort((a, b) => a - b), n = g.length
    if (!n) return null
    const typical = g[n >> 1], seconds = g.reduce((a, b) => a + b, 0) / 1000
    // A late frame is one that skipped at least one refresh of the screen.
    return { seconds, hz: 1000 / typical, late: g.filter((x) => x > typical * 1.5).length / n, longest: g[n - 1] }
  }
}
