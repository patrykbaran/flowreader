import { changed, db, getApp, setApp, uid } from '../core/db'
import type { Profile, ReadingSettings } from '../core/types'

export const base: ReadingSettings = {
  mode: 'classic', flow: 'paged',
  font: 'newyork', size: 19, weight: 400, line: 1.55, letter: 0, word: 0, para: 0.7, indent: false, margin: 26, align: 'justify', hyphens: true,
  theme: 'auto', text: '#1c1c1e', bg: '#ffffff', accent: '#f2b705', dim: 0, header: true, footer: 'chapter',
  autoWpm: 200, autoAdaptive: false, focus: false, focusPos: 0.36, focusLines: 3, focusDim: 0.65,
  rsvpWpm: 300, rsvpWords: 1, rsvpSize: 40, orp: '#d64545', rsvpAdaptive: true, pauseComma: 0.6, pauseSentence: 1.4, pausePara: 2.2, context: true, guides: true,
  ramp: false, rampFrom: 0.7, rampSec: 60, tapTurn: true, swipeSpeed: true, wake: 'playing',
  voice: 'Algieba', voiceRate: 1, english: 'en-US', voiceWake: false,
}
const preset = (id: string, name: string, order: number, s: Partial<ReadingSettings>): Profile => ({ id, name, order, settings: { ...base, ...s } })
export const defaults: Profile[] = [
  preset('classic', 'Classic', 0, {}),
  preset('paper', 'Paper', 1, { font: 'literata', theme: 'custom', bg: '#f7f3ea', text: '#2b2620', accent: '#9a7b4f', size: 18.5, line: 1.6, margin: 30 }),
  preset('night', 'Night', 2, { theme: 'custom', bg: '#000000', text: '#b8a58c', accent: '#8a6f4e', orp: '#d08a4e', dim: 0.1, size: 20, line: 1.65 }),
  preset('relax', 'Relax', 3, { mode: 'auto', flow: 'scroll', font: 'literata', theme: 'sepia', autoWpm: 160, autoAdaptive: true, align: 'left', size: 21, line: 1.7 }),
  preset('focus', 'Focus', 4, { mode: 'auto', flow: 'scroll', autoWpm: 220, focus: true, focusLines: 3, focusDim: 0.75, align: 'left', size: 21, line: 1.7 }),
  preset('deepfocus', 'Deep Focus', 5, { mode: 'rsvp', theme: 'black', rsvpWpm: 280, context: false, guides: true, rsvpSize: 44, pauseSentence: 1.6 }),
  preset('speed', 'Speed', 6, { mode: 'rsvp', rsvpWpm: 480, rsvpWords: 1, pauseComma: 0.4, pauseSentence: 1, pausePara: 1.5, ramp: true, rampFrom: 0.7, rampSec: 90, font: 'sf', weight: 500 }),
  preset('study', 'Study', 7, { flow: 'scroll', font: 'sf', size: 17, line: 1.6, align: 'left', wake: 'always' }),
]

const num = (lo: number, hi: number) => (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d)
const one = <T extends string>(...o: T[]) => (v: unknown, d: T) => (o.includes(v as T) ? (v as T) : d)
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)
const color = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d)
export const limits = {
  size: [12, 40], weight: [300, 800], line: [1.1, 2.4], letter: [-0.03, 0.15], word: [-0.1, 0.6], para: [0, 2], margin: [8, 72], dim: [0, 0.8],
  autoWpm: [20, 1000], focusPos: [0.15, 0.7], focusLines: [1, 9], focusDim: [0.1, 1], rsvpWpm: [50, 1500], rsvpWords: [1, 3], rsvpSize: [20, 72],
  pauseComma: [0, 3], pauseSentence: [0, 5], pausePara: [0, 8], rampFrom: [0.3, 0.95], rampSec: [10, 600], voiceRate: [0.7, 2],
} as const
const n = (k: keyof typeof limits) => num(limits[k][0], limits[k][1])
const schema: { [K in keyof ReadingSettings]: (v: unknown, d: ReadingSettings[K]) => ReadingSettings[K] } = {
  mode: one('classic', 'auto', 'rsvp', 'voice'), flow: one('paged', 'scroll'), font: (v, d) => (typeof v === 'string' && /^[a-z]{1,20}$/.test(v) ? v : d),
  size: n('size'), weight: n('weight'), line: n('line'), letter: n('letter'), word: n('word'), para: n('para'), indent: bool, margin: n('margin'),
  align: one('left', 'justify'), hyphens: bool, theme: one('auto', 'light', 'dark', 'black', 'sepia', 'custom'), text: color, bg: color, accent: color, dim: n('dim'),
  header: bool, footer: one('none', 'progress', 'chapter'), autoWpm: n('autoWpm'), autoAdaptive: bool, focus: bool, focusPos: n('focusPos'), focusLines: n('focusLines'), focusDim: n('focusDim'),
  rsvpWpm: n('rsvpWpm'), rsvpWords: n('rsvpWords'), rsvpSize: n('rsvpSize'), orp: color, rsvpAdaptive: bool, pauseComma: n('pauseComma'), pauseSentence: n('pauseSentence'), pausePara: n('pausePara'),
  context: bool, guides: bool, ramp: bool, rampFrom: n('rampFrom'), rampSec: n('rampSec'), tapTurn: bool, swipeSpeed: bool, wake: one('playing', 'always', 'never'),
  voice: (v, d) => (typeof v === 'string' && /^[A-Z][a-z]{2,20}$/.test(v) ? v : d), voiceRate: n('voiceRate'), english: one('en-US', 'en-GB'), voiceWake: bool,
}
/** Fills gaps and rejects bad values. Also upgrades profiles saved before a setting existed. */
export function cleanSettings(v: unknown, d: ReadingSettings = base): ReadingSettings {
  const o = { ...(v && typeof v === 'object' ? v : {}) } as Record<string, unknown>
  // Before 1.0.2 the indent followed from the paragraph spacing.
  if (o.indent === undefined && typeof o.para === 'number') o.indent = o.para < 0.3
  return Object.fromEntries(Object.entries(schema).map(([k, f]) => [k, (f as (v: unknown, d: unknown) => unknown)(o[k], d[k as keyof ReadingSettings])])) as unknown as ReadingSettings
}
/** Only the keys whose value differs from the profile. */
export function diff(from: ReadingSettings, to: ReadingSettings): Partial<ReadingSettings> {
  return Object.fromEntries(Object.entries(to).filter(([k, v]) => k !== 'mode' && from[k as keyof ReadingSettings] !== v))
}

export async function listProfiles(): Promise<Profile[]> {
  const ps = await (await db()).getAll('profiles')
  return ps.map((p) => ({ ...p, settings: cleanSettings(p.settings) })).sort((a, b) => a.order - b.order)
}
export async function seedProfiles() {
  const d = await db()
  const tx = d.transaction(['profiles', 'kv'], 'readwrite')
  const ps = tx.objectStore('profiles'), kv = tx.objectStore('kv')
  if (!(await ps.count())) defaults.forEach((p) => ps.put(p))
  else if (!(await kv.get('spaced'))) {
    // 1.1 separates paragraphs with space. Built-in profiles still on the old default follow; own ones stay.
    for (const p of await ps.getAll()) if (p.settings.para === 0 && defaults.some((x) => x.id === p.id)) ps.put({ ...p, settings: { ...p.settings, para: base.para } })
  }
  kv.put({ key: 'spaced', value: true })
  await tx.done
}
export async function saveProfile(p: Profile) { await (await db()).put('profiles', p); changed('profiles') }
export async function createProfile(name: string, settings: ReadingSettings): Promise<Profile> {
  const all = await listProfiles()
  const p: Profile = { id: uid(), name: name.trim() || 'Nowy profil', order: (all.at(-1)?.order ?? -1) + 1, settings: { ...settings } }
  await saveProfile(p)
  return p
}
export async function duplicateProfile(p: Profile) {
  const all = await listProfiles()
  const copy: Profile = { id: uid(), name: p.name + ' – kopia', order: p.order + 0.5, settings: { ...p.settings } }
  await orderProfiles([...all, copy].sort((a, b) => a.order - b.order))
  return copy
}
export async function orderProfiles(ps: Profile[]) {
  const tx = (await db()).transaction('profiles', 'readwrite')
  ps.forEach((p, order) => tx.store.put({ ...p, order }))
  await tx.done
  changed('profiles')
}
/** Deletes a profile; the last one stays. Books and the default fall back to an existing profile. */
export async function deleteProfile(id: string) {
  const all = await listProfiles()
  if (all.length < 2) return false
  const d = await db()
  await d.delete('profiles', id)
  if ((await getApp()).defaultProfile === id) await setApp({ defaultProfile: all.find((p) => p.id !== id)!.id })
  const tx = d.transaction('books', 'readwrite')
  for await (const c of tx.store) if (c.value.profileId === id) await c.update({ ...c.value, profileId: undefined })
  await tx.done
  changed('profiles', 'books')
  return true
}
