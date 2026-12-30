import { createRoot } from 'react-dom/client'
import './styles/fonts.css'
import './styles/app.css'
import './styles/book.css'
import './styles/reader.css'
import { App, applyAppearance } from './App'
import { db, getApp } from './core/db'
import { flushPositions, recoverJournal } from './core/position'
import { seedProfiles } from './data/profiles'
import { registerServiceWorker } from './data/pwa'
import { recoverSession } from './data/sessions'
import { tv } from './data/tv'

const root = document.getElementById('root')!
async function boot() {
  const d = await db()
  const app = await getApp()
  applyAppearance(app.appearance)
  await seedProfiles()
  await recoverJournal((await d.getAllKeys('books')) as string[])
  createRoot(root).render(<App initial={app} />)
  void recoverSession()
  tv.start()
}
boot().catch((e) => {
  console.error(e)
  root.innerHTML = '<div class="fatal"><h1>Nie udało się otworzyć biblioteki</h1><p>Zamknij aplikację i otwórz ją ponownie. Jeśli używasz karty prywatnej, przejdź do zwykłej.</p></div>'
})
addEventListener('pagehide', () => void flushPositions())
registerServiceWorker()
