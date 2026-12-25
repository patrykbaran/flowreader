import { useState } from 'react'
import { dropCover, bytes, percent, plural, useLive } from '../ui/hooks'
import { changed, db, deleteBook, patch, put, uid } from '../core/db'
import type { Book, Status } from '../core/types'
import { makeCover } from '../book/import'
import { listProfiles } from '../data/profiles'
import { Cover } from '../ui/Cover'
import { confirm, Group, Icon, prompt, Row, Segmented, Sheet, toast } from '../ui/kit'

export function BookSheet({ book, frac, onClose, onRead }: { book: Book; frac: number; onClose: () => void; onRead: () => void }) {
  const [view, setView] = useState<'main' | 'edit' | 'collections' | 'profile'>('main')
  const [v, setV] = useState(0)
  const collections = useLive(async () => (await (await db()).getAll('collections')).sort((a, b) => a.order - b.order), ['collections']) ?? []
  const profiles = useLive(listProfiles, ['profiles']) ?? []
  const save = (f: (b: Book) => void) => void patch('books', book.id, f)
  const back = () => setView('main')
  const setStatus = (status: Status) => save((b) => { b.status = status; b.finishedAt = status === 'finished' ? (b.finishedAt ?? Date.now()) : undefined })

  if (view === 'edit') return <EditSheet book={book} onClose={back} onCover={() => setV((x) => x + 1)} v={v} />
  if (view === 'collections') return (
    <Sheet key="c" title="Kolekcje" onClose={back}>
      <Group>
        {collections.map((c) => { const on = book.collections.includes(c.id); return <Row key={c.id} title={c.name} onClick={() => save((b) => { b.collections = on ? b.collections.filter((x) => x !== c.id) : [...b.collections, c.id] })}>{on && <Icon name="check" size={18} w={2.2} />}</Row> })}
        <Row title="Nowa kolekcja" onClick={async () => { const n = await prompt('Nowa kolekcja', '', 'Utwórz'); if (!n) return; const id = uid(); await put('collections', { id, name: n, order: Date.now() }); save((b) => { b.collections = [...b.collections, id] }) }} leading={<Icon name="plus" size={18} />} />
      </Group>
    </Sheet>
  )
  if (view === 'profile') return (
    <Sheet key="p" title="Profil dla tej książki" onClose={back}>
      <Group foot="Książka zawsze otworzy się w przypisanym profilu.">
        <Row title="Bez przypisania" onClick={() => { save((b) => { b.profileId = undefined }) }}>{!book.profileId && <Icon name="check" size={18} w={2.2} />}</Row>
        {profiles.map((p) => <Row key={p.id} title={p.name} onClick={() => save((b) => { b.profileId = p.id })}>{book.profileId === p.id && <Icon name="check" size={18} w={2.2} />}</Row>)}
      </Group>
    </Sheet>
  )
  return (
    <Sheet key="m" title="Książka" onClose={onClose} tall>
      <div className="book-head"><Cover book={book} version={v} /><h1>{book.title}</h1><p>{book.author || 'Autor nieznany'}</p>
        <button className="primary" onClick={onRead}>{frac > 0 && book.status !== 'finished' ? `Czytaj dalej · ${percent(frac)}` : 'Czytaj'}</button></div>
      <Group><div className="srow"><Segmented label="Status" value={book.status} options={[['unread', 'Do przeczytania'], ['reading', 'W trakcie'], ['finished', 'Przeczytana']]} onChange={setStatus} /></div>
        <Row title="Ulubiona" onClick={() => save((b) => { b.favorite = !b.favorite })}><Icon name="heart" size={20} fill={book.favorite} /></Row>
        <Row title="Kolekcje" value={collections.filter((c) => book.collections.includes(c.id)).map((c) => c.name).join(', ')} chevron onClick={() => setView('collections')} />
        <Row title="Profil czytania" value={profiles.find((p) => p.id === book.profileId)?.name ?? ''} chevron onClick={() => setView('profile')} />
        <Row title="Edytuj dane i okładkę" chevron onClick={() => setView('edit')} />
      </Group>
      {book.description && <Group title="Opis"><p className="desc">{book.description}</p></Group>}
      <Group title="Informacje">
        {book.series && <Row title="Seria" value={book.series} />}
        {book.publisher && <Row title="Wydawca" value={book.publisher} />}
        <Row title="Długość" value={plural(book.words, 'słowo', 'słowa', 'słów')} />
        <Row title="Plik" value={`${book.format.toUpperCase()}, ${bytes(book.size)}`} />
      </Group>
      <Group><Row title="Usuń książkę" danger onClick={async () => { if (await confirm(`Usunąć „${book.title}”?`, 'Znikną też notatki, zakładki i postęp tej książki. Statystyki pozostaną.', 'Usuń', true)) { await deleteBook(book.id); dropCover(book.id); onClose(); toast('Usunięto książkę') } }} /></Group>
    </Sheet>
  )
}

function EditSheet({ book, onClose, onCover, v }: { book: Book; onClose: () => void; onCover: () => void; v: number }) {
  const [f, set] = useState({ title: book.title, author: book.author, series: book.series ?? '', publisher: book.publisher ?? '', year: book.year ?? '', language: book.language })
  const field = (k: keyof typeof f, label: string) => <label className="field"><span>{label}</span><input value={f[k]} onChange={(e) => set({ ...f, [k]: e.target.value })} /></label>
  const save = async () => {
    await patch('books', book.id, (b) => { Object.assign(b, { ...f, title: f.title.trim() || b.title, series: f.series || undefined, publisher: f.publisher || undefined, year: f.year || undefined }) })
    onClose()
  }
  const cover = async (file?: File) => {
    if (!file) return
    const c = await makeCover(book.id, file.type, file)
    if (!c) { toast('Nie udało się odczytać obrazu'); return }
    await (await db()).put('covers', c)
    dropCover(book.id)
    await patch('books', book.id, (b) => { b.hasCover = true })
    changed('books'); onCover()
  }
  return (
    <Sheet title="Dane książki" onClose={onClose} tall action={<button className="act strong" onClick={() => void save()}>Zapisz</button>}>
      <div className="book-head"><Cover book={book} version={v} /><label className="link">Zmień okładkę<input type="file" accept="image/*" hidden onChange={(e) => void cover(e.target.files?.[0])} /></label></div>
      <Group>{field('title', 'Tytuł')}{field('author', 'Autor')}{field('series', 'Seria')}{field('publisher', 'Wydawca')}{field('year', 'Rok')}{field('language', 'Język')}</Group>
    </Sheet>
  )
}
