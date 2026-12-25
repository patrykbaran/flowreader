import type { Book } from '../core/types'
import { percent, useCover } from './hooks'

export function Cover({ book, frac, version }: { book: Book; frac?: number; version?: number }) {
  const [url, ref] = useCover(book.id, book.hasCover, version)
  return (
    <span className={`cover${url ? '' : ' plain'}`} ref={ref}>
      {url ? <img src={url} alt="" draggable={false} /> : !book.hasCover && <span className="cover-t"><b>{book.title}</b><i>{book.author}</i></span>}
      {frac !== undefined && <span className="badge">{book.status === 'finished' ? '✓' : percent(frac)}</span>}
    </span>
  )
}
