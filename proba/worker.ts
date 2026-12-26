/// <reference types="@webgpu/types" />
import { createOpfsCache, createTextToSpeech, initRunntime, type TextToSpeech, type Voice } from 'runntime/zoo'
import { models } from 'runntime/zoo'
import tgpu from 'typegpu'
import { Verbalizer } from 'verbalis/core'
import { language as english } from 'verbalis/en'
import { language as polish } from 'verbalis/pl'
import { toPcm } from './wav.ts'

export type ToWorker = { type: 'load' } | { type: 'speak'; id: number; key: number; text: string; voice: Voice; steps: number } | { type: 'forget' }
export type FromWorker =
  | { type: 'progress'; done: number; total: number } | { type: 'net'; bytes: number }
  | { type: 'ready'; ms: number; f16: boolean; gpu: string } | { type: 'clip'; id: number; key: number; pcm: Int16Array; ms: number }
  | { type: 'error'; at: 'load' | 'speak'; id?: number; key?: number; message: string } | { type: 'lost'; reason: string } | { type: 'forgotten' }

const post = (m: FromWorker, move: Transferable[] = []) => self.postMessage(m, { transfer: move })
const spoken = { pl: new Verbalizer(polish()), en: new Verbalizer(english()) } as Record<string, Verbalizer>
let tts: TextToSpeech | null = null
/** Turns true once the system has taken the graphics card away. */
let gone: Promise<boolean> = Promise.resolve(false)

async function load() {
  const t = performance.now()
  if (!(await navigator.gpu?.requestAdapter())) throw Error('Ta przeglądarka nie daje dostępu do karty graficznej. Potrzebny jest iPhone z iOS 26 lub nowszym.')
  const root = await tgpu.init({ adapter: { powerPreference: 'high-performance' }, device: { optionalFeatures: ['subgroups', 'shader-f16'] } })
  gone = root.device.lost.then((i) => { post({ type: 'lost', reason: `${i.reason} ${i.message}`.trim() }); return true })
  initRunntime(root)
  const cache = await createOpfsCache('lektor-proba')
  let net = 0
  tts = await createTextToSpeech({ ...models.textToSpeech.REVERB.INT4, verbalize: (s, l) => spoken[l]?.process(s) ?? s }, {
    cache, onProgress: (_n, done, total) => post({ type: 'progress', done, total }), onBytes: (b) => post({ type: 'net', bytes: net += b }),
  })
  const a = root.device.adapterInfo
  post({ type: 'ready', ms: performance.now() - t, f16: root.device.features.has('shader-f16'), gpu: [a?.vendor, a?.architecture].filter(Boolean).join(' ') })
}

self.onmessage = async ({ data: m }: MessageEvent<ToWorker>) => {
  if (m.type === 'load') return void load().catch((e) => post({ type: 'error', at: 'load', message: String(e?.message ?? e) }))
  if (m.type === 'forget') { await (await createOpfsCache('lektor-proba'))?.clear(); return post({ type: 'forgotten' }) }
  try {
    const t = performance.now(), pcm = toPcm(await tts!.synthesize(m.text.trim(), m.voice, { steps: m.steps }))
    post({ type: 'clip', id: m.id, key: m.key, pcm, ms: performance.now() - t }, [pcm.buffer])
  } catch (e) {
    // A lost card fails the sentence first and reports itself a moment later; the sentence is fine and must not be skipped.
    if (await Promise.race([gone, new Promise<boolean>((r) => setTimeout(r, 500, false))])) return
    post({ type: 'error', at: 'speak', id: m.id, key: m.key, message: String((e as Error)?.message ?? e) })
  }
}
