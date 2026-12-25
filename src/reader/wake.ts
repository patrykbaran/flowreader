let lock: WakeLockSentinel | null = null
let want = false
/** Keeps the screen on. iOS releases the lock whenever the app is hidden, so it is taken again on return. */
export function keepAwake(on: boolean) {
  want = on
  if (on) void acquire(); else { void lock?.release().catch(() => {}); lock = null }
}
async function acquire() {
  if (!want || lock || document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return
  try {
    const l = await navigator.wakeLock.request('screen')
    if (!want) { void l.release(); return }
    lock = l
    l.addEventListener('release', () => { if (lock === l) lock = null })
  } catch { /* low power mode or unsupported */ }
}
document.addEventListener('visibilitychange', () => void acquire())
