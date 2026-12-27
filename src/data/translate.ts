import { db } from '../core/db'
import { GoogleError, googleKey, meter, post, size } from './google'

/** Paragraphs go to Google Cloud Translation under the reader's own key. Each one is kept on the phone and never paid for twice. */
const ENDPOINT = 'https://translation.googleapis.com/language/translate/v2'
/** Google translates the first 500 thousand characters of each month for free. The translator stops before that. */
export const LIMIT = 450_000
/** Characters on an average book page. */
export const PER_PAGE = 1800
const counter = meter('tlumacz-licznik')
export const translated = counter.used, countTranslated = counter.count

export async function translate(texts: string[], source: string): Promise<string[]> {
  const n = texts.reduce((a, t) => a + size(t), 0)
  if (!googleKey()) throw new GoogleError('Tłumacz potrzebuje klucza Google.', 'fatal')
  if (translated() + n > LIMIT) throw new GoogleError('Darmowy limit tłumaczeń na ten miesiąc jest prawie wyczerpany. Nowe fragmenty wrócą pierwszego dnia miesiąca.', 'fatal')
  const r = await post(ENDPOINT, 'Cloud Translation API', { q: texts, target: 'pl', format: 'text', ...(source ? { source } : {}) }, n, countTranslated)
  const out = r?.data?.translations?.map((t: { translatedText?: unknown }) => t.translatedText)
  if (!Array.isArray(out) || out.length !== texts.length || !out.every((t) => typeof t === 'string')) throw new GoogleError('Google zwrócił niepełne tłumaczenie.', 'bad')
  return out as string[]
}

/** Everything already translated in one section, by the offset where the paragraph starts. */
export async function keptTranslations(bookId: string, s: number): Promise<Map<number, string>> {
  const all = await (await db()).getAll('translations', IDBKeyRange.bound([bookId, s], [bookId, s, []]))
  return new Map(all.map((x) => [x.id[2], x.text]))
}
export async function keepTranslations(bookId: string, s: number, list: [number, string][]) {
  const tx = (await db()).transaction('translations', 'readwrite')
  for (const [o, text] of list) void tx.store.put({ id: [bookId, s, o], text })
  await tx.done
}
export const countTranslations = async () => (await db()).count('translations')
export const clearTranslations = async () => (await db()).clear('translations')
