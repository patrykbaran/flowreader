import { useEffect, useState } from 'react'
import { googleKey, setGoogleKey } from '../data/google'
import { clearRecordings, LIMIT, PER_HOUR, recordings, used } from '../data/speech'
import { clearTranslations, countTranslations, LIMIT as TEXT_LIMIT, PER_PAGE, translated } from '../data/translate'
import { bytes, plural } from '../ui/hooks'
import { confirm, Group, Row, Sheet, toast } from '../ui/kit'

type P = { onClose: () => void; onReady?: () => void }

/** The narrator and the translator share one Google key. */
function KeyForm({ foot, onSaved }: { foot: string; onSaved: (k: string) => void }) {
  const [v, set] = useState('')
  const save = () => { const k = v.trim(); if (k) { setGoogleKey(k); onSaved(k) } }
  return <form onSubmit={(e) => { e.preventDefault(); save() }}>
    <Group foot={foot}>
      <label className="field"><input className="secret" aria-label="Klucz Google" placeholder="Klucz Google" value={v} autoComplete="off" autoCapitalize="off" spellCheck={false} enterKeyHint="done" onChange={(e) => set(e.target.value)} /></label>
    </Group>
    <button className="primary" type="submit">Zapisz klucz</button>
  </form>
}
function useKey({ onClose, onReady }: P) {
  const [key, setKey] = useState(googleKey)
  const saved = (k: string) => { setKey(k); if (onReady) { onClose(); onReady() } else toast('Zapisano klucz') }
  const remove = <Row title="Usuń klucz" danger onClick={async () => { if (await confirm('Usunąć klucz Google?', 'Lektor i tłumacz przestaną pobierać nowe fragmenty. Klucz nadal będzie ważny w Google Cloud.', 'Usuń', true)) { setGoogleKey(''); setKey('') } }} />
  return { key, saved, remove }
}

/** The narrator's use this month and what it keeps on the phone. */
export function VoiceSheet(p: P) {
  const { key, saved, remove } = useKey(p), [kept, setKept] = useState<number | null>(null)
  useEffect(() => void recordings().then(setKept), [])
  const n = used(), hours = Math.floor(Math.max(0, LIMIT - n) / PER_HOUR)
  return (
    <Sheet title="Lektor" onClose={p.onClose}>
      {!key ? <KeyForm onSaved={saved} foot="Klucz do usługi Cloud Text-to-Speech z Twojego konta Google Cloud. Zostaje w tym telefonie. Google dostaje tylko tekst, którego słuchasz." /> : <>
        <Group title="W tym miesiącu" foot="Lektor zatrzyma się przed końcem darmowego limitu Google. Nagrane fragmenty czyta dalej.">
          <Row title="Wykorzystane" value={`${n.toLocaleString('pl')} z ${LIMIT.toLocaleString('pl')} znaków`} />
          <Row title="Zostało" value={hours ? `około ${plural(hours, 'godzina', 'godziny', 'godzin')}` : 'mniej niż godzina'} />
        </Group>
        <Group foot="Usłyszane fragmenty zostają w telefonie, więc ponowne słuchanie nic nie zużywa.">
          <Row title="Nagrania" value={kept === null ? '' : kept ? bytes(kept) : 'Brak'} />
          {!!kept && <Row title="Usuń nagrania" danger onClick={async () => { if (await confirm('Usunąć nagrania lektora?', 'Ponowne słuchanie tych fragmentów zużyje znaki z limitu.', 'Usuń', true)) { await clearRecordings(); setKept(0) } }} />}
          {remove}
        </Group>
      </>}
    </Sheet>
  )
}

export function TranslateSheet(p: P) {
  const { key, saved, remove } = useKey(p), [kept, setKept] = useState<number | null>(null)
  useEffect(() => void countTranslations().then(setKept), [])
  const n = translated(), pages = Math.floor(Math.max(0, TEXT_LIMIT - n) / PER_PAGE)
  return (
    <Sheet title="Tłumacz" onClose={p.onClose}>
      {!key ? <KeyForm onSaved={saved} foot="Klucz do usługi Cloud Translation z Twojego konta Google Cloud. Zostaje w tym telefonie. Google dostaje tylko akapity, które czytasz, i kilka następnych." /> : <>
        <Group title="W tym miesiącu" foot="Tłumacz zatrzyma się przed końcem darmowego limitu Google. Przetłumaczone akapity widać dalej.">
          <Row title="Wykorzystane" value={`${n.toLocaleString('pl')} z ${TEXT_LIMIT.toLocaleString('pl')} znaków`} />
          <Row title="Zostało" value={`około ${plural(pages, 'strona', 'strony', 'stron')}`} />
        </Group>
        <Group foot="Włączysz go w otwartej książce, w dolnym pasku. Tłumaczy Google Translate. Lektor używa tego samego klucza.">
          <Row title="Zapisane akapity" value={kept === null ? '' : kept ? kept.toLocaleString('pl') : 'Brak'} />
          {!!kept && <Row title="Usuń tłumaczenia" danger onClick={async () => { if (await confirm('Usunąć zapisane tłumaczenia?', 'Ponowne czytanie tych fragmentów po polsku zużyje znaki z limitu.', 'Usuń', true)) { await clearTranslations(); setKept(0) } }} />}
          {remove}
        </Group>
      </>}
    </Sheet>
  )
}
