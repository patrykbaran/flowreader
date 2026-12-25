import { useMemo, useRef, useState } from 'react'
import { importFile, similar } from '../book/import'
import { ImportError } from '../book/errors'
import { db, del, isQuota, put, setApp, uid } from '../core/db'
import type { AppSettings, Book } from '../core/types'
import { requestPersistence } from '../data/storage'
import { fold } from '../reader/search'
import { Cover } from '../ui/Cover'
import { percent, plural, useLive } from '../ui/hooks'
import { confirm, Group, Icon, IconButton, prompt, Row, Segmented, Sheet, toast } from '../ui/kit'
import { BookSheet } from './BookSheet'

type Filter = { k: 'all' } | { k: 'status'; v: Book['status'] } | { k: 'fav' } | { k: 'col'; v: string }
const statusName = { reading: 'W trakcie', unread: 'Do przeczytania', finished: 'Przeczytane' }
const sorts: [AppSettings['sort'], string][] = [['recent', 'Ostatnio czytane'], ['added', 'Ostatnio dodane'], ['title', 'Tytuł'], ['author', 'Autor'], ['progress', 'Postęp']]

export function Library({ app, onOpen }: { app: AppSettings; onOpen: (id: string) => void }) {
  const books = useLive(async () => (await db()).getAll('books'), ['books'])
  const fracs = useLive(async () => new Map((await (await db()).getAll('positions')).map((p) => [p.bookId, p.frac])), ['positions'])
  const collections = useLive(async () => (await (await db()).getAll('collections')).sort((a, b) => a.order - b.order), ['collections']) ?? []
  const [filter, setFilter] = useState<Filter>({ k: 'all' })
  const [sheet, setSheet] = useState<'filter' | 'sort' | null>(null)
  const [detail, setDetail] = useState<string | null>(null)
  const [query, setQuery] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const press = useRef<{ t: number; long: boolean }>({ t: 0, long: false })

  const list = useMemo(() => {
    const f = fracs ?? new Map<string, number>()
    let l = books ?? []
    if (filter.k === 'status') l = l.filter((b) => b.status === filter.v)
    if (filter.k === 'fav') l = l.filter((b) => b.favorite)
    if (filter.k === 'col') l = l.filter((b) => b.collections.includes(filter.v))
    if (query) { const q = fold(query.trim()); l = l.filter((b) => fold(`${b.title} ${b.author} ${b.series ?? ''}`).includes(q)) }
    const surname = (b: Book) => b.author.split(',')[0].trim().split(' ').at(-1) ?? ''
    const by: Record<AppSettings['sort'], (a: Book, b: Book) => number> = {
      recent: (a, b) => (b.openedAt ?? b.addedAt) - (a.openedAt ?? a.addedAt), added: (a, b) => b.addedAt - a.addedAt, title: (a, b) => a.title.localeCompare(b.title, 'pl'),
      author: (a, b) => surname(a).localeCompare(surname(b), 'pl') || a.title.localeCompare(b.title, 'pl'), progress: (a, b) => (f.get(b.id) ?? 0) - (f.get(a.id) ?? 0),
    }
    return [...l].sort(by[app.sort])
  }, [books, fracs, filter, query, app.sort])
  const reading = useMemo(() => (books ?? []).filter((b) => b.status === 'reading' && b.openedAt).sort((a, b) => b.openedAt! - a.openedAt!).slice(0, 6), [books])

  const add = async (files: FileList | null) => {
    if (!files?.length) return
    const all = [...files]
    let added = 0, last = ''
    const errors: string[] = []
    for (let i = 0; i < all.length; i++) {
      const tag = all.length > 1 ? ` ${i + 1} z ${all.length}` : ''
      toast(`Dodawanie${tag}…`)
      try {
        const { book, duplicate } = await importFile(all[i], (p) => toast(`Dodawanie${tag}: ${Math.round(p * 100)}%…`))
        if (duplicate) { last = `„${book.title}” jest już w bibliotece`; continue }
        added++; last = `Dodano „${book.title}”`
        const twin = similar(book, books ?? [])
        if (twin) last = `Dodano „${book.title}”. Masz już inny plik tej książki.`
      } catch (e) {
        console.warn('import', e)
        errors.push(`${all[i].name}: ${e instanceof ImportError ? e.message : isQuota(e) ? new ImportError('quota').message : new ImportError('corrupt').message}`)
      }
    }
    if (input.current) input.current.value = ''
    if (added) void requestPersistence()
    toast(all.length > 1 && added ? `Dodano ${plural(added, 'książkę', 'książki', 'książek')}` : errors.length ? '' : last)
    if (errors.length) await confirm(errors.length === 1 ? 'Nie dodano książki' : `Nie dodano plików: ${errors.length}`, errors.slice(0, 5).join('\n'), 'OK')
  }

  const current = books?.find((b) => b.id === detail)
  const title = filter.k === 'all' ? 'Wszystkie' : filter.k === 'fav' ? 'Ulubione' : filter.k === 'status' ? statusName[filter.v] : collections.find((c) => c.id === filter.v)?.name ?? 'Wszystkie'
  // Long press opens the details; a plain tap opens the book.
  const hold = (id: string) => ({
    onPointerDown: () => { press.current.long = false; press.current.t = window.setTimeout(() => { press.current.long = true; setDetail(id) }, 480) },
    onPointerUp: () => clearTimeout(press.current.t), onPointerLeave: () => clearTimeout(press.current.t), onPointerCancel: () => clearTimeout(press.current.t),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
    onClick: () => { if (!press.current.long) onOpen(id) },
  })
  if (!books || !fracs) return <main className="screen" />
  const pick = <input ref={input} type="file" multiple hidden aria-label="Dodaj książki" accept=".epub,.txt,application/epub+zip,text/plain" onChange={(e) => void add(e.target.files)} />

  return (
    <main className="screen">
      {pick}
      <header className="top">
        <h1>Biblioteka</h1>
        {books.length > 0 && <IconButton icon="search" label="Szukaj" onClick={() => setQuery(query === null ? '' : null)} />}
        <IconButton icon="plus" label="Dodaj książkę" onClick={() => input.current?.click()} />
      </header>
      {!books.length ? (
        <div className="empty"><p>Dodaj pierwszą książkę z aplikacji Pliki.</p><button className="primary" onClick={() => input.current?.click()}>Wybierz plik</button><small>EPUB lub TXT, bez zabezpieczeń DRM</small></div>
      ) : <>
        {query !== null && <div className="search"><Icon name="search" size={18} /><input autoFocus type="search" enterKeyHint="search" placeholder="Tytuł lub autor" aria-label="Szukaj w bibliotece" value={query} onChange={(e) => setQuery(e.target.value)} /></div>}
        {query === null && filter.k === 'all' && reading.length > 0 && <section>
          <h2>Kontynuuj czytanie</h2>
          <div className="continue" key={reading[0].id}>{reading.map((b) => { const f = fracs.get(b.id) ?? 0; return (
            <button key={b.id} className="cont" {...hold(b.id)}><Cover book={b} /><span><b>{b.title}</b><small>{b.author}</small><span className="bar"><i style={{ width: percent(f) }} /></span><small>{percent(f)}</small></span></button>) })}</div>
        </section>}
        <div className="bar-h"><button className="pick" onClick={() => setSheet('filter')}><h2>{title}</h2><Icon name="down" size={16} w={2.2} /></button><IconButton icon="more" label="Sortowanie i widok" onClick={() => setSheet('sort')} /></div>
        {!list.length ? <p className="none">{query ? 'Brak wyników.' : 'Nie ma tu jeszcze żadnych książek.'}</p> : app.view === 'grid'
          ? <div className="grid">{list.map((b) => <button key={b.id} className="tile" aria-label={`${b.title}, ${b.author}`} {...hold(b.id)}><Cover book={b} frac={b.status === 'unread' ? undefined : fracs.get(b.id) ?? 0} /></button>)}</div>
          : <div className="blist">{list.map((b) => <div key={b.id} className="bitem"><button {...hold(b.id)}><Cover book={b} /><span><b>{b.title}</b><small>{b.author}</small><small>{b.status === 'reading' ? percent(fracs.get(b.id) ?? 0) : b.status === 'finished' ? 'Przeczytana' : ''}</small></span></button><IconButton icon="more" label={`Szczegóły: ${b.title}`} onClick={() => setDetail(b.id)} /></div>)}</div>}
      </>}
      {sheet === 'filter' && <Sheet title="Pokaż" onClose={() => setSheet(null)}>
        <Group>{([[{ k: 'all' }, 'Wszystkie'], [{ k: 'status', v: 'reading' }, statusName.reading], [{ k: 'status', v: 'unread' }, statusName.unread], [{ k: 'status', v: 'finished' }, statusName.finished], [{ k: 'fav' }, 'Ulubione']] as [Filter, string][]).map(([f, t]) =>
          <Row key={t} title={t} onClick={() => setFilter(f)}>{title === t && filter.k !== 'col' && <Icon name="check" size={18} w={2.2} />}</Row>)}</Group>
        <Group title="Kolekcje">
          {collections.map((c) => <div className="prow" key={c.id}><Row title={c.name} value={books.filter((b) => b.collections.includes(c.id)).length} onClick={() => setFilter({ k: 'col', v: c.id })}>{filter.k === 'col' && filter.v === c.id && <Icon name="check" size={18} w={2.2} />}</Row>
            <IconButton icon="close" size={16} label={`Usuń kolekcję ${c.name}`} onClick={async () => { if (await confirm(`Usunąć kolekcję „${c.name}”?`, 'Książki pozostaną w bibliotece.', 'Usuń', true)) { await del('collections', c.id); if (filter.k === 'col' && filter.v === c.id) setFilter({ k: 'all' }) } }} /></div>)}
          <Row title="Nowa kolekcja" leading={<Icon name="plus" size={18} />} onClick={async () => { const n = await prompt('Nowa kolekcja', '', 'Utwórz'); if (n) await put('collections', { id: uid(), name: n, order: Date.now() }) }} />
        </Group>
      </Sheet>}
      {sheet === 'sort' && <Sheet title="Widok" onClose={() => setSheet(null)}>
        <Group><div className="srow"><Segmented label="Układ biblioteki" value={app.view} options={[['grid', 'Okładki'], ['list', 'Lista']]} onChange={(view) => void setApp({ view })} /></div></Group>
        <Group title="Sortuj według">{sorts.map(([k, t]) => <Row key={k} title={t} onClick={() => void setApp({ sort: k })}>{app.sort === k && <Icon name="check" size={18} w={2.2} />}</Row>)}</Group>
      </Sheet>}
      {current && <BookSheet book={current} frac={fracs.get(current.id) ?? 0} onClose={() => setDetail(null)} onRead={() => { setDetail(null); onOpen(current.id) }} />}
    </main>
  )
}
