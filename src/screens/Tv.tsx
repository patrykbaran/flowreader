import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { fraction, tocIndex } from '../core/position'
import { cleanUrl, LinkError, type Playing } from '../data/link'
import { saveAddress, savedAddress, tv } from '../data/tv'
import type { ReaderController } from '../reader/controller'
import { percent } from '../ui/hooks'
import { confirm, Group, Icon, Row, Segmented, Sheet, toast } from '../ui/kit'

export const useTv = () => useSyncExternalStore(tv.subscribe, tv.get)

/** Pairing with the television and ending it. */
export function TvSettings({ onClose }: { onClose: () => void }) {
  const { paired } = useTv()
  const [url, setUrl] = useState(savedAddress), [code, setCode] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const digits = code.replace(/\D/g, '')
  const go = async () => {
    const u = cleanUrl(url)
    if (!u) { setError('To nie jest adres bazy. Kończy się na firebasedatabase.app.'); return }
    if (digits.length !== 8) { setError('Kod ma 8 cyfr.'); return }
    setBusy(true); setError('')
    try { saveAddress(u); await tv.connect(u, digits); toast('Połączono z telewizorem'); onClose() } catch (e) { setError(e instanceof LinkError ? e.message : 'Nie udało się połączyć.'); if (!(e instanceof LinkError)) console.error(e) }
    setBusy(false)
  }
  return <Sheet title="Telewizor" onClose={onClose}>
    {paired ? <Group foot="Otwórz książkę i dotknij znaku telewizora obok ustawień wyglądu. Miejsce w książce jest wspólne.">
      <Row title="Telewizor" value="Połączony" />
      <Row title="Rozłącz" danger onClick={async () => { if (await confirm('Rozłączyć telewizor?', 'Książki zostaną w telefonie. Żeby połączyć się znowu, trzeba będzie wpisać nowy kod.', 'Rozłącz', true)) await tv.disconnect() }} />
    </Group> : <form onSubmit={(e) => { e.preventDefault(); void go() }}>
      <Group foot={error || 'Kod pokazuje FlowReader na telewizorze. Książka przechodzi przez Twoją bazę Firebase zaszyfrowana, a klucz mają tylko telefon i telewizor.'}>
        <label className="field"><input aria-label="Adres bazy" placeholder="Adres bazy Firebase" value={url} inputMode="url" autoComplete="off" autoCapitalize="off" spellCheck={false} onChange={(e) => setUrl(e.target.value)} /></label>
        <label className="field"><input className="code" aria-label="Kod z telewizora" placeholder="Kod z telewizora" value={digits.replace(/^(\d{4})(?=\d)/, '$1 ')} inputMode="numeric" autoComplete="off" maxLength={9} onChange={(e) => setCode(e.target.value)} /></label>
      </Group>
      <button className="primary" type="submit" disabled={busy}>{busy ? 'Łączę…' : 'Połącz'}</button>
    </form>}
  </Sheet>
}

/** The phone as a remote. Closing it leaves the television reading. */
export function TvRemote({ c, onClose }: { c: ReaderController; onClose: () => void }) {
  const { state: s, here, waiting, sending, problem } = useTv()
  const book = c.book, mine = s?.book === book.id && !s.need, ready = here && mine && s.loading === null && sending === null
  const again = useRef(false)
  const show = () => { const x = c.get(); void tv.show(book, x.mode === 'rsvp' ? 'rsvp' : 'auto', { auto: x.settings.autoWpm, rsvp: x.settings.rsvpWpm }) }
  useEffect(() => {
    const end = tv.use()
    show()
    // The phone's text follows when the remote is put away.
    return () => { void tv.adopt(tv.get().state?.pos ?? null).catch(() => {}); end() }
  }, [])
  // The television lost the book, for example after being reinstalled.
  useEffect(() => { if (s?.need === book.id && !again.current) { again.current = true; show() } }, [s?.need])
  const p = s?.pos?.bookId === book.id ? s.pos : c.get().pos
  const mode = s?.mode ?? 'auto', wpm = s?.wpm[mode] ?? 200, step = mode === 'auto' ? 10 : 20
  const tempo = (d: number) => { const v = Math.min(800, Math.max(60, wpm + d * step)); tv.send({ do: 'tempo', v }, { wpm: { ...s!.wpm, [mode]: v } }) }
  const text = problem || (sending !== null ? `Wysyłam książkę: ${percent(sending)}` : here && (!mine || s.loading !== null) ? 'Telewizor pobiera książkę…' : !ready ? (waiting ? 'Łączę…' : 'Otwórz FlowReadera na telewizorze') : s.ended ? 'Koniec książki' : [book.toc[tocIndex(book, p)]?.title, percent(fraction(book, p))].filter(Boolean).join(' · '))
  return <Sheet title="Telewizor" onClose={onClose} className="remote">
    <p className="remote-s" role="status">{text}</p>
    <div className="tempo-row">
      <button className="round" aria-label={mode === 'auto' ? 'Akapit wstecz' : 'Zdanie wstecz'} disabled={!ready} onClick={() => tv.send({ do: 'back' }, { ended: false })}><Icon name="back" size={20} /></button>
      <button className="play" aria-label={s?.playing ? 'Pauza na telewizorze' : 'Czytaj na telewizorze'} disabled={!ready || s.ended} onClick={() => tv.send({ do: s!.playing ? 'pause' : 'play' }, { playing: !s!.playing })}><Icon name={s?.playing ? 'pause' : 'play'} fill={!s?.playing} size={26} /></button>
      <button className="round" aria-label={mode === 'auto' ? 'Akapit dalej' : 'Zdanie dalej'} disabled={!ready} onClick={() => tv.send({ do: 'next' })}><Icon name="forward" size={20} /></button>
    </div>
    <Segmented<Playing> label="Tryb na telewizorze" value={mode} options={[['auto', 'Autoscroll'], ['rsvp', 'RSVP']]} onChange={(m) => { if (ready) tv.send({ do: 'mode', v: m }, { mode: m }) }} />
    <Group>
      <div className="row"><span className="row-t"><span>Tempo</span></span><span className="row-v">{wpm} sł./min</span><Two less="Wolniej" more="Szybciej" off={!ready} on={tempo} /></div>
      <div className="row"><span className="row-t"><span>Tekst</span></span><span className="row-v">{Math.round((s?.scale ?? 1) * 100)}%</span><Two less="Mniejszy tekst" more="Większy tekst" off={!ready} on={(d) => { const v = Math.min(1.8, Math.max(0.6, Math.round((s!.scale + d * 0.1) * 10) / 10)); tv.send({ do: 'size', v }, { scale: v }) }} /></div>
    </Group>
    <button className="link" onClick={() => { if (ready && s.playing) void tv.send({ do: 'pause' }, { playing: false }); onClose() }}>Czytaj na telefonie</button>
  </Sheet>
}
const Two = ({ less, more, off, on }: { less: string; more: string; off: boolean; on: (d: 1 | -1) => void }) => <span className="two">
  <button type="button" aria-label={less} disabled={off} onClick={() => on(-1)}><Icon name="minus" size={18} /></button><button type="button" aria-label={more} disabled={off} onClick={() => on(1)}><Icon name="plus" size={18} /></button></span>
