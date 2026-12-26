export const RATE = 24000

/** 24 kHz mono clip, brought to a common loudness so sentences do not jump in volume. */
export function toPcm(a: Float32Array): Int16Array {
  let sum = 0, n = 0, peak = 0
  for (const x of a) { const v = Math.abs(x); if (v > 0.01) { sum += x * x; n++ } if (v > peak) peak = v }
  const gain = n ? Math.min(0.11 / Math.sqrt(sum / n), 0.97 / peak, 3) : 1
  const out = new Int16Array(a.length)
  for (let i = 0; i < a.length; i++) out[i] = Math.max(-1, Math.min(1, a[i] * gain)) * 32767
  // The first and last milliseconds fade, which removes clicks at the joints.
  const f = Math.min(120, a.length >> 1)
  for (let i = 0; i < f; i++) { out[i] *= i / f; out[out.length - 1 - i] *= i / f }
  return out
}

export function wav(parts: { pcm: Int16Array; pause: number }[]): Blob {
  const body: BlobPart[] = []
  let bytes = 0
  for (const { pcm, pause } of parts) {
    const gap = new Int16Array(Math.round(pause * RATE))
    body.push(pcm as Int16Array<ArrayBuffer>, gap); bytes += pcm.byteLength + gap.byteLength
  }
  const h = new DataView(new ArrayBuffer(44)), tag = (o: number, s: string) => [...s].forEach((c, i) => h.setUint8(o + i, c.charCodeAt(0)))
  tag(0, 'RIFF'); h.setUint32(4, 36 + bytes, true); tag(8, 'WAVEfmt '); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true)
  h.setUint32(24, RATE, true); h.setUint32(28, RATE * 2, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); tag(36, 'data'); h.setUint32(40, bytes, true)
  return new Blob([h, ...body], { type: 'audio/wav' })
}

/** Cuts the silence at both ends, so pauses between sentences are ours and always the same. */
export function trim(a: Float32Array): Float32Array {
  const keep = Math.round(RATE * 0.04)
  let from = 0, to = a.length
  while (from < to && Math.abs(a[from]) < 0.004) from++
  while (to > from && Math.abs(a[to - 1]) < 0.004) to--
  return from === to ? a : a.subarray(Math.max(0, from - keep), Math.min(a.length, to + keep))
}
