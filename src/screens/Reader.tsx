import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import { atFraction, fraction, tocIndex } from '../core/position'
import { db } from '../core/db'
import type { Annotation, AppSettings, Book, BookState, Mode, Position, Profile } from '../core/types'
import { createProfile, limits, listProfiles } from '../data/profiles'
import { ReaderController, type Snapshot } from '../reader/controller'
import { search, type Hit } from '../reader/search'
import { useLive } from '../ui/hooks'
import { confirm, Group, Icon, IconButton, prompt, Row, Segmented, Sheet, Slider, toast } from '../ui/kit'
import { ProfileList } from './Profiles'
import { AutoPane, ClassicPane, RsvpPane, TextPane, ThemePane, VoicePane, WakePane } from './SettingsEditor'
import { TranslateSheet, VoiceSheet } from './Voice'

const time = (min: number) => (min < 1 ? 'poniżej minuty' : min < 60 ? `${Math.round(min)} min` : `${Math.floor(min / 60)} godz. ${Math.round(min % 60)} min`)
const pct = (f: number) => (f * 100).toLocaleString('pl', { maximumFractionDigits: f < 0.1 ? 1 : 0 }) + '%'
type SheetName = 'toc' | 'look' | 'profiles' | null
const modeName = { classic: 'Klasyczny', auto: 'Autoscroll', rsvp: 'RSVP', voice: 'Lektor' }

export function Reader({ id, app, onClose }: { id: string; app: AppSettings; onClose: () => void }) {
  const [data, setData] = useState<{ book: Book; profiles: Profile[]; state?: BookState } | null>(null)
  useEffect(() => {
    void (async () => {
      const d = await db()
      const [book, profiles, state] = await Promise.all([d.get('books', id), listProfiles(), d.get('states', id)])
      if (book && profiles.length) setData({ book, profiles, state }); else onClose()
    })()
  }, [id])
  return data ? <Open {...data} app={app} onClose={onClose} /> : <div className="reader" />
}

function Open({ book, profiles: initial, state, app, onClose }: { book: Book; profiles: Profile[]; state?: BookState; app: AppSettings; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null), host = useRef<HTMLDivElement>(null)
  const [c, setC] = useState<ReaderController | null>(null)
  const [note, setNote] = useState<{ text: string; at: Position } | null>(null)
  const [ann, setAnn] = useState<Annotation | null>(null)
  const [key, setKey] = useState<'voice' | 'translate' | null>(null)
  useEffect(() => {
    const x = new ReaderController(root.current!, host.current!, book, initial, state, app.defaultProfile, {
      external: (url) => void confirm('Otworzyć stronę w przeglądarce?', url, 'Otwórz').then((ok) => { if (ok) open(url, '_blank', 'noopener,noreferrer') }),
      note: (text, at) => setNote({ text, at }), annotation: setAnn, needKey: setKey, trouble: toast,
    })
    setC(x)
    if (import.meta.env.DEV || location.hostname.endsWith('.test')) (window as unknown as { reader: unknown }).reader = x
    x.start().catch((e) => { console.error(e); toast('Nie udało się otworzyć książki'); onClose() })
    return () => x.destroy()
  }, [])
  return (
    <div className="reader" ref={root}>
      <div className="host" ref={host} />
      {c && <Chrome c={c} app={app} onClose={onClose} note={note} setNote={setNote} ann={ann} setAnn={setAnn} />}
      {c && key === 'voice' && <VoiceSheet onClose={() => setKey(null)} onReady={() => c.play()} />}
      {c && key === 'translate' && <TranslateSheet onClose={() => setKey(null)} onReady={() => void c.setTranslate(true)} />}
    </div>
  )
}

function Chrome({ c, app, onClose, note, setNote, ann, setAnn }: { c: ReaderController; app: AppSettings; onClose: () => void; note: { text: string; at: Position } | null; setNote: (n: null) => void; ann: Annotation | null; setAnn: (a: Annotation | null) => void }) {
  const s = useSyncExternalStore(c.subscribe, c.get)
  const [sheet, setSheet] = useState<SheetName>(null)
  const profiles = useLive(listProfiles, ['profiles'])
  useEffect(() => { if (profiles?.length) c.setProfiles(profiles) }, [profiles, c])
  const st = s.settings, paged = s.mode === 'classic' && st.flow === 'paged' && !s.translate
  const show = s.chrome && s.ready && !s.selection
  const band = st.focusLines * st.size * st.line
  const open = (n: SheetName) => { c.halt(); setSheet(n) }
  return <>
    {s.mode === 'auto' && st.focus && <div className={`focus${s.playing ? '' : ' off'}`} style={{ '--from': `calc(${st.focusPos * 100}% - ${st.size * (st.line - 1) * 0.5 + 4}px)`, '--band': `${band + 6}px`, '--fd': st.focusDim } as CSSProperties}><i /><i /></div>}
    {s.translate && s.mode !== 'rsvp' && <div className={`by${show ? ' in' : ''}`}>Google Translate</div>}
    <div className="dim" />
    {paged && st.header && <div className={`r-head${show ? ' hide' : ''}`}>{s.chapter || c.book.title}</div>}
    {paged && st.footer !== 'none' && s.page && <div className={`r-foot${show ? ' hide' : ''}`}>{st.footer === 'progress' ? pct(s.frac) : pagesLeft(c.book, s)}</div>}
    {s.mode === 'rsvp' && !s.playing && s.context && <div className="ctx">{st.context && <p>{s.context.before}<b>{s.context.now}</b>{s.context.after}</p>}</div>}
    {s.mode !== 'classic' && s.playing && <div className="thin"><i style={{ width: `${s.frac * 100}%` }} /></div>}
    <div className={`hud${s.hud || s.voice.status ? ' on' : ''}`} role="status">{s.hud || s.voice.status}</div>

    <header className={`bar-top${show ? ' on' : ''}`} inert={!show}>
      <IconButton icon="back" label="Wróć do biblioteki" onClick={onClose} />
      <h1>{c.book.title}</h1>
      <IconButton icon="list" label="Spis treści" onClick={() => open('toc')} />
      <IconButton icon="bookmark" label={s.bookmarked ? 'Usuń zakładkę' : 'Dodaj zakładkę'} on={s.bookmarked} onClick={() => void c.toggleBookmark()} />
    </header>
    {s.back && show && <button className="back-pill" onClick={() => void c.goBack()}><Icon name="undo" size={16} w={2} />Wróć do {pct(fraction(c.book, s.back))}</button>}

    <footer className={`bar-bottom${show ? ' on' : ''}`} inert={!show}>
      {s.mode !== 'classic' && <Transport c={c} s={s} />}
      <Scrubber c={c} s={s} />
      <Segmented<Mode> label="Tryb czytania" value={s.mode} options={Object.entries(modeName) as [Mode, string][]} onChange={(m) => void c.setMode(m)} />
      <div className="tools">
        <button className="prof" onClick={() => open('profiles')}><span>{s.profile.name}</span>{s.dirty && <small>zmieniony</small>}<Icon name="down" size={14} w={2.2} /></button>
        {c.canTranslate && <button className={`icon-btn trans${s.translate ? ' lit' : ''}`} aria-label="Tłumaczenie na polski" aria-pressed={s.translate} onClick={() => void c.setTranslate(!s.translate)}><Icon name="translate" /></button>}
        <button className="icon-btn" aria-label="Wygląd i ustawienia" onClick={() => open('look')}><Icon name="aa" /></button>
      </div>
    </footer>

    {s.selection && <div className="sel-bar" onPointerDown={(e) => e.preventDefault()}>
      <button onClick={() => void c.highlight()}>Zaznacz</button><button onClick={async () => { const a = await c.highlight(); if (a) setAnn(a) }}>Notatka</button>
      <button onClick={() => { void navigator.clipboard?.writeText(s.selection!.text); getSelection()?.removeAllRanges(); toast('Skopiowano') }}>Kopiuj</button>
    </div>}
    {sheet === 'toc' && <Contents c={c} s={s} onClose={() => setSheet(null)} onNote={setAnn} />}
    {sheet === 'look' && <Look c={c} s={s} onClose={() => setSheet(null)} />}
    {sheet === 'profiles' && profiles && <Sheet title="Profil czytania" onClose={() => setSheet(null)} tall>
      {s.dirty && <Group title="Zmienione ustawienia" foot="Zmiany działają teraz tylko w tej książce.">
        <Row title={`Zapisz w profilu „${s.profile.name}”`} onClick={() => void c.overwriteProfile().then(() => toast('Zapisano profil'))} />
        <Row title="Przywróć ustawienia profilu" onClick={() => c.revert()} />
      </Group>}
      <ProfileList profiles={profiles} active={s.profile.id} defaultId={app.defaultProfile} onPick={(p) => { setSheet(null); void c.setProfile(p.id) }} />
      <Group><Row title="Zapisz obecny wygląd jako nowy profil" onClick={async () => { const n = await prompt('Nowy profil', '', 'Zapisz'); if (n) { const p = await createProfile(n, c.current); c.setProfiles(await listProfiles()); await c.setProfile(p.id); toast(`Zapisano profil „${n}”`) } }} /></Group>
    </Sheet>}
    {note && <Sheet title="Przypis" onClose={() => setNote(null)}><p className="fnote">{note.text}</p><button className="link" onClick={() => { setNote(null); c.visit(note.at) }}>Przejdź do przypisu</button></Sheet>}
    {ann && <NoteSheet key={ann.id} a={ann} onClose={() => setAnn(null)} onSave={(note) => void c.putAnnotation({ ...ann, note })} onDelete={() => { void c.removeAnnotation(ann.id); setAnn(null) }} />}
  </>
}

function pagesLeft(b: Book, s: Snapshot) {
  const [k, n] = s.page!
  const next = b.toc[tocIndex(b, s.pos) + 1]
  // Exact while the chapter ends with this section, which is how nearly all books are built.
  if (next && next.s === s.pos.s) return pct(s.frac)
  const left = n - k - 1
  return left === 0 ? 'Ostatnia strona rozdziału' : `Do końca rozdziału: ${left} ${left === 1 ? 'strona' : left % 10 >= 2 && left % 10 <= 4 && (left % 100 < 12 || left % 100 > 14) ? 'strony' : 'stron'}`
}

const hinted = () => { try { return !!localStorage.getItem('lektor-dotyk') } catch { return true } }
function Transport({ c, s }: { c: ReaderController; s: Snapshot }) {
  const k = c.tempoKey, v = s.settings[k], voice = s.mode === 'voice', step = voice ? 0.05 : k === 'rsvpWpm' ? 10 : 5
  const set = (d: number) => c.setTempo(Math.min(limits[k][1], Math.max(limits[k][0], v + d)))
  return <div className="transport">
    {s.mode !== 'auto' && <div className="steps">
      <button aria-label="Akapit wstecz" onClick={() => c.step(-1, 'para')}>Akapit</button><button aria-label="Zdanie wstecz" onClick={() => c.step(-1, 'sentence')}>Zdanie</button>{!voice && <button aria-label="Słowo wstecz" onClick={() => c.step(-1, 'word')}>Słowo</button>}
      <span>Cofnij o</span>
    </div>}
    <div className="tempo-row">
      <button className="round" aria-label="Wolniej" onClick={() => set(-step)}><Icon name="minus" size={20} /></button>
      <button className="play" aria-label={s.ended ? 'Koniec książki' : voice ? 'Słuchaj' : 'Czytaj'} disabled={s.ended} onClick={() => c.toggle()}><Icon name="play" fill size={26} /></button>
      <button className="round" aria-label="Szybciej" onClick={() => set(step)}><Icon name="plus" size={20} /></button>
    </div>
    <p>{s.voice.failure || (s.ended ? 'Koniec książki' : !voice ? `${v} słów/min` : `Tempo ${v.toLocaleString('pl')}×${hinted() ? '' : ' · dotknij zdania, aby czytać od niego'}`)}</p>
  </div>
}

function Scrubber({ c, s }: { c: ReaderController; s: Snapshot }) {
  const [drag, setDrag] = useState<number | null>(null)
  const f = drag ?? s.frac
  const at = useMemo(() => (drag === null ? null : atFraction(c.book, drag)), [drag, c])
  const ch = at ? c.book.toc[tocIndex(c.book, at)]?.title : null
  return <div className="scrub">
    <Slider label="Postęp w książce" text={pct(f)} min={0} max={1} step={0.0005} value={f} onChange={setDrag} onCommit={(v) => { if (drag !== null) void c.go(atFraction(c.book, v)); setDrag(null) }} />
    <div><span>{drag === null ? `Rozdział: ${time(s.chapterLeft)}` : ch ?? ''}</span><span>{drag === null ? `${pct(f)} · zostało ${time(s.bookLeft)}` : pct(f)}</span></div>
  </div>
}

function Look({ c, s, onClose }: { c: ReaderController; s: Snapshot; onClose: () => void }) {
  const [tab, setTab] = useState<'text' | 'theme' | 'mode'>(s.mode === 'classic' ? 'text' : 'mode')
  const p = { value: s.settings, onChange: (d: Parameters<typeof c.update>[0]) => c.update(d), ownFonts: c.book.fonts.length > 0, english: c.speaksEnglish, translated: s.translate }
  return <Sheet title="Wygląd" onClose={onClose} className="look" action={s.dirty ? <button className="act" onClick={() => c.revert()}>Przywróć</button> : undefined}
    head={<div className="head-pad"><Segmented label="Ustawienia" value={tab} options={[['text', 'Tekst'], ['theme', 'Motyw'], ['mode', modeName[s.mode]]]} onChange={setTab} /></div>}>
    {tab === 'text' && <TextPane {...p} />}
    {tab === 'theme' && <ThemePane {...p} />}
    {tab === 'mode' && <>{s.mode === 'classic' ? <ClassicPane {...p} /> : s.mode === 'auto' ? <AutoPane {...p} /> : s.mode === 'voice' ? <VoicePane {...p} /> : <RsvpPane {...p} />}{s.mode !== 'voice' && <WakePane {...p} />}</>}
  </Sheet>
}

function Contents({ c, s, onClose, onNote }: { c: ReaderController; s: Snapshot; onClose: () => void; onNote: (a: Annotation) => void }) {
  const [tab, setTab] = useState<'toc' | 'marks' | 'notes'>('toc'), [q, setQ] = useState(''), [hits, setHits] = useState<Hit[]>([]), [busy, setBusy] = useState(false)
  const here = useRef<HTMLDivElement>(null)
  const cur = tocIndex(c.book, s.pos)
  useEffect(() => { here.current?.scrollIntoView({ block: 'center' }) }, [tab, q === ''])
  useEffect(() => {
    const ac = new AbortController()
    setHits([])
    if (q.trim().length < 2) { setBusy(false); return }
    setBusy(true)
    const t = setTimeout(async () => {
      const all: Hit[] = []
      for await (const h of search(c.book, c.sectionText, q, ac.signal)) { all.push(...h); setHits([...all]) }
      if (!ac.signal.aborted) setBusy(false)
    }, 220)
    return () => { clearTimeout(t); ac.abort() }
  }, [q, c])
  const go = (p: Position) => { onClose(); c.visit({ s: p.s, o: p.o }) }
  const marks = s.annotations.filter((a) => a.type === 'bookmark'), notes = s.annotations.filter((a) => a.type === 'highlight')
  const chapter = (p: Position) => c.book.toc[tocIndex(c.book, p)]?.title
  return <Sheet title={c.book.title} onClose={onClose} tall head={<div className="head-pad">
    <div className="search"><Icon name="search" size={18} /><input type="search" enterKeyHint="search" placeholder="Szukaj w książce" aria-label="Szukaj w książce" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    {!q && <Segmented label="Zawartość" value={tab} options={[['toc', 'Rozdziały'], ['marks', 'Zakładki'], ['notes', 'Notatki']]} onChange={setTab} />}</div>}>
    {q ? <>{hits.length > 0 && <Group>{hits.map((h, i) => <Row key={i} title={<span className="hit">{h.before}<b>{h.match}</b>{h.after}</span>} sub={chapter(h)} onClick={() => { onClose(); c.showHit(h) }} />)}</Group>}
      {!hits.length && q.trim().length > 1 && <p className="none">{busy ? 'Szukam…' : 'Brak wyników.'}</p>}{hits.length >= 200 && <p className="none">Pokazano pierwsze 200 wyników.</p>}</>
      : tab === 'toc' ? <Group>{c.book.toc.map((t, i) => <div key={i} ref={i === cur ? here : undefined} className={i === cur ? 'cur' : ''} style={{ paddingLeft: t.depth * 16 }}><Row title={t.title} value={pct((c.book.sections[t.s].start + t.o) / c.book.chars)} onClick={() => go(t)} /></div>)}{!c.book.toc.length && <p className="none">Ta książka nie ma spisu treści.</p>}</Group>
      : tab === 'marks' ? (marks.length ? <Group>{marks.map((a) => <div className="prow" key={a.id}><Row title={<span className="quote">{a.text}</span>} sub={chapter(a)} onClick={() => go(a)} /><IconButton icon="close" size={16} label="Usuń zakładkę" onClick={() => void c.removeAnnotation(a.id)} /></div>)}</Group> : <p className="none">Zakładkę dodasz ikoną w prawym górnym rogu.</p>)
      : notes.length ? <Group>{notes.map((a) => <div className="prow" key={a.id}><Row title={<span className="quote">{a.text}</span>} sub={a.note || chapter(a)} onClick={() => go(a)} /><IconButton icon="note" size={20} label="Edytuj notatkę" onClick={() => onNote(a)} /></div>)}</Group> : <p className="none">Przytrzymaj tekst, aby go zaznaczyć i dodać notatkę.</p>}
  </Sheet>
}

function NoteSheet({ a, onClose, onSave, onDelete }: { a: Annotation; onClose: () => void; onSave: (n: string) => void; onDelete: () => void }) {
  const [v, set] = useState(a.note)
  const last = useRef(a.note)
  last.current = v
  // Closing by any route keeps what was typed.
  const deleted = useRef(false)
  useEffect(() => () => { if (!deleted.current && last.current !== a.note) onSave(last.current) }, [])
  return <Sheet title="Notatka" onClose={onClose} action={<button className="act danger" onClick={() => { deleted.current = true; onDelete() }}>Usuń</button>}>
    <blockquote className="quote full">{a.text}</blockquote>
    <textarea className="note" aria-label="Treść notatki" placeholder="Dodaj notatkę" value={v} rows={5} onChange={(e) => set(e.target.value)} />
  </Sheet>
}
