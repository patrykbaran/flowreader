import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { getApp } from './core/db'
import type { AppSettings } from './core/types'
import { prefersDark, themes } from './reader/typography'
import { Activity } from './screens/Activity'
import { Library } from './screens/Library'
import { Reader } from './screens/Reader'
import { Settings } from './screens/Settings'
import { useLive } from './ui/hooks'
import { Icon, Overlays, toast, type IconName } from './ui/kit'

type Tab = 'library' | 'activity' | 'settings'
const tabs: [Tab, string, IconName][] = [['library', 'Biblioteka', 'books'], ['activity', 'Aktywność', 'activity'], ['settings', 'Ustawienia', 'gear']]

export function applyAppearance(a: AppSettings['appearance']) {
  const t = a === 'auto' ? (prefersDark() ? 'dark' : 'light') : a
  document.documentElement.dataset.theme = t
  const bg = t === 'dark' ? '#000000' : themes[t].bg
  document.documentElement.style.background = bg
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', bg)
}

export function App({ initial }: { initial: AppSettings }) {
  const app = useLive(getApp, ['kv']) ?? initial
  const [tab, setTab] = useState<Tab>('library')
  const [reading, setReading] = useState<string | null>(null)
  useLayoutEffect(() => {
    // While a book is open the reader owns the status bar color.
    const go = () => { if (!reading) applyAppearance(app.appearance) }
    go()
    const mq = matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener('change', go)
    return () => mq.removeEventListener('change', go)
  }, [app.appearance, reading])
  // The library is taken out of the page while reading, so nothing under the book can scroll.
  const scrolled = useRef(0)
  useLayoutEffect(() => { if (!reading) scrollTo(0, scrolled.current) }, [reading])
  useEffect(() => {
    // The reader is a history entry, so the iOS edge swipe closes it.
    if (history.state?.reader) history.replaceState(null, '')
    const pop = () => setReading(null)
    addEventListener('popstate', pop)
    return () => removeEventListener('popstate', pop)
  }, [])
  const open = (id: string) => { scrolled.current = scrollY; history.pushState({ reader: id }, ''); toast(''); setReading(id) }
  return <>
    <div className="app" hidden={!!reading}>
      {tab === 'library' && <Library app={app} onOpen={open} />}
      {tab === 'activity' && <Activity app={app} />}
      {tab === 'settings' && <Settings app={app} />}
      <nav className="tabs">{tabs.map(([k, t, i]) => <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => { setTab(k); scrollTo(0, 0) }}><Icon name={i} size={25} fill={false} w={tab === k ? 2.1 : 1.6} /><span>{t}</span></button>)}</nav>
    </div>
    {reading && <Reader key={reading} id={reading} app={app} onClose={() => history.back()} />}
    <Overlays />
  </>
}
