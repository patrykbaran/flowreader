import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { db, setApp } from '../core/db'
import type { AppSettings } from '../core/types'
import { createBackup, exportProfiles, restore, saveFile } from '../data/backup'
import { listProfiles } from '../data/profiles'
import { update } from '../data/pwa'
import { requestPersistence, storageInfo, type StorageInfo } from '../data/storage'
import { bytes, percent, plural, useLive } from '../ui/hooks'
import { confirm, Group, Row, Segmented, Sheet, toast } from '../ui/kit'
import { ProfileList } from './Profiles'
import { TvSettings, useTv } from './Tv'
import { VoiceSheet } from './Voice'

export function Settings({ app }: { app: AppSettings }) {
  const profiles = useLive(listProfiles, ['profiles']) ?? []
  const [sheet, setSheet] = useState<'profiles' | 'voice' | 'tv' | 'storage' | 'backup' | null>(null)
  const { paired } = useTv()
  const fresh = useSyncExternalStore(update.subscribe, update.available)
  return (
    <main className="screen">
      <header className="top"><h1>Ustawienia</h1></header>
      {fresh && <Group><Row title="Nowa wersja jest gotowa" sub="Biblioteka i postępy pozostaną bez zmian" onClick={() => update.apply()}><span className="act strong">Uruchom</span></Row></Group>}
      <Group>
        <Row title="Profile czytania" value={profiles.find((p) => p.id === app.defaultProfile)?.name} chevron onClick={() => setSheet('profiles')} />
        <Row title="Lektor" chevron onClick={() => setSheet('voice')} />
        <Row title="Telewizor" value={paired ? 'Połączony' : undefined} chevron onClick={() => setSheet('tv')} />
      </Group>
      <Group title="Wygląd aplikacji"><div className="srow"><Segmented label="Wygląd aplikacji" value={app.appearance} options={[['auto', 'Auto'], ['light', 'Jasny'], ['sepia', 'Sepia'], ['dark', 'Ciemny'], ['black', 'Czarny']]} onChange={(appearance) => void setApp({ appearance })} /></div></Group>
      <Group>
        <Row title="Pamięć" chevron onClick={() => setSheet('storage')} />
        <Row title="Kopia zapasowa" value={app.lastBackup ? new Date(app.lastBackup).toLocaleDateString('pl', { day: 'numeric', month: 'short' }) : 'Jeszcze nie utworzono'} chevron onClick={() => setSheet('backup')} />
      </Group>
      {!matchMedia('(display-mode: standalone)').matches && <Group title="Dodaj do ekranu początkowego" foot="W Safari dotknij Udostępnij, a potem „Do ekranu początkowego”. Aplikacja z ekranu początkowego działa na pełnym ekranie i lepiej chroni zapisane książki. Ma własną bibliotekę, więc najpierw ją zainstaluj, a potem dodaj książki."><></></Group>}
      {sheet === 'profiles' && <Sheet title="Profile czytania" onClose={() => setSheet(null)} tall><ProfileList profiles={profiles} defaultId={app.defaultProfile} /></Sheet>}
      {sheet === 'voice' && <VoiceSheet onClose={() => setSheet(null)} />}
      {sheet === 'tv' && <TvSettings onClose={() => setSheet(null)} />}
      {sheet === 'storage' && <Storage onClose={() => setSheet(null)} />}
      {sheet === 'backup' && <Backup onClose={() => setSheet(null)} />}
    </main>
  )
}

function Storage({ onClose }: { onClose: () => void }) {
  const [info, setInfo] = useState<StorageInfo | null>(null)
  const books = useLive(async () => (await (await db()).getAll('books')).sort((a, b) => b.size - a.size), ['books']) ?? []
  const load = () => void storageInfo().then(setInfo)
  useEffect(load, [books.length])
  return (
    <Sheet title="Pamięć" onClose={onClose} tall>
      <Group foot={info?.persisted ? 'System nie usunie danych aplikacji, gdy zabraknie miejsca.' : 'System może usunąć dane, gdy zabraknie miejsca. Rób kopie zapasowe.'}>
        <Row title="Zajęte" value={info ? bytes(info.used) : ''} />
        <Row title="Dostępne dla aplikacji" value={info?.quota ? bytes(Math.max(0, info.quota - info.used)) : 'Nieznane'} />
        <Row title="Trwałe przechowywanie" value={info?.persisted ? 'Włączone' : 'Wyłączone'} />
        {info && !info.persisted && <Row title="Poproś o trwałe przechowywanie" onClick={async () => { toast((await requestPersistence()) ? 'Włączono trwałe przechowywanie' : 'System odmówił. Dodaj aplikację do ekranu początkowego i spróbuj ponownie.'); load() }} />}
      </Group>
      {books.length > 0 && <Group title="Książki" foot="Książkę usuniesz w bibliotece: przytrzymaj okładkę.">{books.map((b) => <Row key={b.id} title={b.title} value={bytes(b.size)} />)}</Group>}
    </Sheet>
  )
}

function Backup({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(''), [file, setFile] = useState<File | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const make = async () => {
    setBusy('Przygotowywanie…')
    try { setFile(await createBackup((p) => setBusy(`Przygotowywanie: ${percent(p)}`))) } catch (e) { console.error(e); toast('Nie udało się utworzyć kopii') }
    setBusy('')
  }
  const load = async (f?: File) => {
    if (!f) return
    if (!(await confirm('Przywrócić dane z pliku?', 'Dane z kopii zostaną dołączone do obecnych. Nic nie zostanie usunięte.', 'Przywróć'))) return
    setBusy('Przywracanie…')
    try {
      const r = await restore(f, (p) => setBusy(`Przywracanie: ${percent(p)}`))
      const parts = [r.books && plural(r.books, 'książka', 'książki', 'książek'), r.profiles && plural(r.profiles, 'profil', 'profile', 'profili')].filter(Boolean)
      toast((parts.length ? 'Przywrócono: ' + parts.join(', ') : 'Wszystko z tej kopii jest już w aplikacji') + (r.failed ? `. Nie udało się: ${r.failed}` : ''))
    } catch (e) { toast(e instanceof Error && e.message ? e.message : 'Nie udało się odczytać kopii') }
    setBusy('')
    if (input.current) input.current.value = ''
  }
  return (
    <Sheet title="Kopia zapasowa" onClose={onClose}>
      <Group foot="Kopia zawiera książki, postępy, notatki, profile i statystyki. Zapisz ją w aplikacji Pliki.">
        {/* Sharing needs a fresh tap, so preparing and saving are two steps. */}
        {file ? <Row title="Zapisz kopię" sub={`${file.name}, ${bytes(file.size)}`} onClick={async () => { if (await saveFile(file)) { await setApp({ lastBackup: Date.now() }); setFile(null) } }}><span className="act strong">Zapisz</span></Row>
          : <Row title={busy || 'Utwórz kopię zapasową'} disabled={!!busy} onClick={() => void make()} />}
        <Row title="Przywróć z kopii" disabled={!!busy} onClick={() => input.current?.click()} />
      </Group>
      <Group><Row title="Eksportuj same profile" onClick={async () => void saveFile(await exportProfiles())} /><Row title="Importuj profile" onClick={() => input.current?.click()} /></Group>
      <input ref={input} type="file" hidden aria-label="Plik kopii zapasowej" accept=".zip,.json,application/zip,application/json" onChange={(e) => void load(e.target.files?.[0])} />
    </Sheet>
  )
}
