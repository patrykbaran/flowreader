import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const paths = {
  books: 'M5 4.5h3.5v15H5zM8.5 4.5H12v15H8.5zM13.2 5.6l3.4-.9 3.4 13.9-3.4.9z',
  activity: 'M4 19.5V13M9.33 19.5V8M14.67 19.5v-9M20 19.5v-15',
  gear: 'M12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6zM19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.3 1a7 7 0 0 0-2.1-1.2L14.2 3h-4l-.4 2.5a7 7 0 0 0-2.1 1.2l-2.3-1-2 3.4 2 1.5a7 7 0 0 0 0 2.4l-2 1.5 2 3.4 2.3-1a7 7 0 0 0 2.1 1.2l.4 2.5h4l.4-2.5a7 7 0 0 0 2.1-1.2l2.3 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z',
  plus: 'M12 5v14M5 12h14', minus: 'M5 12h14', search: 'M10.8 4.5a6.3 6.3 0 1 0 0 12.6 6.3 6.3 0 0 0 0-12.6zM15.4 15.4l4.6 4.6', close: 'M6 6l12 12M18 6L6 18', check: 'M5 12.5l4.5 4.5L19 7',
  back: 'M14.5 5L7.5 12l7 7', forward: 'M9.5 5l7 7-7 7', down: 'M6 9.5l6 6 6-6', more: 'M5.5 12h.01M12 12h.01M18.5 12h.01',
  list: 'M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01', bookmark: 'M7 4.5h10v15.2l-5-4-5 4z', heart: 'M12 19.5S4.5 15 4.5 9.6A4 4 0 0 1 12 7.7a4 4 0 0 1 7.5 1.9c0 5.4-7.5 9.9-7.5 9.9z',
  translate: 'M3.8 6.3h9.4M8.5 4.2v2.1M11.2 6.3c-.7 3.3-3.1 6-6.9 7.4M6 9c1 2.1 2.9 3.8 5.2 4.6M12.2 20l4.1-9.6 4.1 9.6M13.6 16.8h5.4',
  play: 'M8 5.2v13.6L19 12z', pause: 'M8.2 5.5v13M15.8 5.5v13', undo: 'M8.5 4.5L4.5 8.5l4 4M4.5 8.5H14a5.5 5.5 0 0 1 0 11H9', para: 'M19.5 5.5h-15M19.5 12h-15M12 18.5H4.5', note: 'M5 5h14v10.5L15 19.5H5zM15 19.5v-4h4', grip: 'M5 9.5h14M5 14.5h14',
}
export type IconName = keyof typeof paths | 'aa'
export function Icon({ name, size = 24, fill, w = 1.7 }: { name: IconName; size?: number; fill?: boolean; w?: number }) {
  if (name === 'aa') return <span className="icon-aa" aria-hidden><small>A</small>A</span>
  return <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={name === 'more' || name === 'list' ? w + 0.5 : name === 'pause' ? 3.4 : w} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={paths[name]} /></svg>
}
export function IconButton({ icon, label, on, onClick, size, disabled }: { icon: IconName; label: string; on?: boolean; onClick: () => void; size?: number; disabled?: boolean }) {
  return <button className="icon-btn" aria-label={label} aria-pressed={on} disabled={disabled} onClick={onClick}><Icon name={icon} fill={on} size={size} /></button>
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  // `switch` renders the native iOS control, including its own haptic feedback (Safari 17.4+).
  return <input type="checkbox" className="switch" aria-label={label} checked={on} onChange={(e) => onChange(e.target.checked)} {...{ switch: '' }} />
}
export function Slider({ value, min, max, step, onChange, onCommit, label, text }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void; onCommit?: (v: number) => void; label: string; text?: string }) {
  return <input type="range" className="slider" aria-label={label} aria-valuetext={text} min={min} max={max} step={step} value={value} style={{ '--p': `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
    onChange={(e) => onChange(Number(e.target.value))} onPointerUp={(e) => onCommit?.(Number(e.currentTarget.value))} onKeyUp={(e) => onCommit?.(Number(e.currentTarget.value))} />
}
export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  const i = Math.max(0, options.findIndex(([v]) => v === value))
  return (
    <div className="seg" role="radiogroup" aria-label={label} style={{ '--n': options.length, '--i': i } as CSSProperties}>
      <i className="seg-thumb" />
      {options.map(([v, t]) => <button key={v} role="radio" aria-checked={v === value} onClick={() => v !== value && onChange(v)}>{t}</button>)}
    </div>
  )
}
export function Row({ title, sub, value, children, onClick, danger, chevron, leading, disabled }: { title: ReactNode; sub?: ReactNode; value?: ReactNode; children?: ReactNode; onClick?: () => void; danger?: boolean; chevron?: boolean; leading?: ReactNode; disabled?: boolean }) {
  const inner = <>{leading}<span className="row-t"><span>{title}</span>{sub && <small>{sub}</small>}</span>{value !== undefined && <span className="row-v">{value}</span>}{children}{chevron && <span className="chev"><Icon name="forward" size={15} w={2.2} /></span>}</>
  return onClick ? <button className={`row${danger ? ' danger' : ''}`} onClick={onClick} disabled={disabled}>{inner}</button> : <div className="row">{inner}</div>
}
export function SliderRow({ title, text, ...p }: Parameters<typeof Slider>[0] & { title: string; text: string }) {
  return <div className="srow"><div><span>{title}</span><span className="row-v">{text}</span></div><Slider {...p} text={text} label={title} /></div>
}
export const Group = ({ title, foot, children }: { title?: string; foot?: ReactNode; children: ReactNode }) => <section className="group">{title && <h3>{title}</h3>}<div className="group-b">{children}</div>{foot && <p>{foot}</p>}</section>

let depth = 0
/** Bottom sheet: drag the header down, tap outside or press Escape to close. */
export function Sheet({ title, onClose, children, tall, action, className = '', head }: { title: string; onClose: () => void; children: ReactNode; tall?: boolean; action?: ReactNode; className?: string; head?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [closing, setClosing] = useState(false)
  const drag = useRef<{ y: number; t: number; d: number } | null>(null)
  const id = useId()
  const close = useRef(onClose)
  close.current = onClose
  const dismiss = () => { setClosing(true); setTimeout(() => close.current(), 260) }
  useEffect(() => {
    const level = ++depth, before = document.activeElement as HTMLElement | null
    ref.current?.focus({ preventScroll: true })
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && level === depth) dismiss() }
    addEventListener('keydown', key)
    return () => { depth--; removeEventListener('keydown', key); before?.focus?.({ preventScroll: true }) }
  }, [])
  const move = (e: React.PointerEvent) => {
    if (!drag.current) return
    drag.current.d = Math.max(0, e.clientY - drag.current.y)
    ref.current!.style.transform = `translateY(${drag.current.d}px)`
  }
  const up = () => {
    const d = drag.current, el = ref.current!
    drag.current = null
    if (!d) return
    el.style.transition = ''
    if (d.d > 110 || (d.d > 24 && d.d / (performance.now() - d.t) > 0.5)) { el.style.transform = 'translateY(100%)'; dismiss() } else el.style.transform = ''
  }
  return createPortal(
    <div className={`sheet-wrap${closing ? ' closing' : ''}`}>
      <div className="scrim" onClick={dismiss} />
      <div ref={ref} className={`sheet${tall ? ' tall' : ''} ${className}`} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}>
        <header onPointerDown={(e) => { if ((e.target as HTMLElement).closest('button')) return; drag.current = { y: e.clientY, t: performance.now(), d: 0 }; ref.current!.style.transition = 'none'; e.currentTarget.setPointerCapture(e.pointerId) }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <i className="grabber" />
          <h2 id={id}>{title}</h2>
          {action}
          <button className="x" aria-label="Zamknij" onClick={dismiss}><Icon name="close" size={15} w={2.4} /></button>
        </header>
        {head}
        <div className="sheet-b">{children}</div>
      </div>
    </div>, document.body)
}

// Alerts, prompts and toasts, callable from anywhere.
type Ask = { title: string; text?: string; ok: string; danger?: boolean; input?: string; done: (v: string | null) => void }
let setAsk: (a: Ask | null) => void = () => {}, setToast: (t: string) => void = () => {}
export const confirm = (title: string, text: string, ok: string, danger = false) => new Promise<boolean>((r) => setAsk({ title, text, ok, danger, done: (v) => r(v !== null) }))
export const prompt = (title: string, input = '', ok = 'Zapisz') => new Promise<string | null>((r) => setAsk({ title, input, ok, done: (v) => r(v?.trim() || null) }))
export const toast = (t: string) => setToast(t)
export function Overlays() {
  const [ask, a] = useState<Ask | null>(null), [text, t] = useState(''), [show, s] = useState(false), [val, v] = useState('')
  const timer = useRef(0)
  setAsk = (x) => { v(x?.input ?? ''); a(x) }
  setToast = (x) => { t(x); s(!!x); clearTimeout(timer.current); if (x && !x.endsWith('…')) timer.current = window.setTimeout(() => s(false), 3200) }
  const end = (r: string | null) => { ask?.done(r); a(null) }
  return createPortal(<>
    <div className={`toast${show ? ' on' : ''}`} role="status">{text}</div>
    {ask && <div className="alert-wrap"><form className="alert" role="alertdialog" aria-modal="true" aria-label={ask.title} onSubmit={(e) => { e.preventDefault(); end(val) }}>
      <h2>{ask.title}</h2>{ask.text && <p>{ask.text}</p>}
      {ask.input !== undefined && <input autoFocus aria-label={ask.title} value={val} maxLength={80} onChange={(e) => v(e.target.value)} />}
      <div><button type="button" onClick={() => end(null)}>Anuluj</button><button type="submit" className={ask.danger ? 'danger' : 'strong'}>{ask.ok}</button></div>
    </form></div>}
  </>, document.body)
}
