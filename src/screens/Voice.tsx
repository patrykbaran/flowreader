import { useEffect, useState } from 'react'
import { clearRecordings, LIMIT, PER_HOUR, recordings, setSpeechKey, speechKey, used } from '../data/speech'
import { bytes, plural } from '../ui/hooks'
import { confirm, Group, Row, Sheet, toast } from '../ui/kit'

/** The narrator's key, what it has used this month and what it keeps on the phone. */
export function VoiceSheet({ onClose, onReady }: { onClose: () => void; onReady?: () => void }) {
  const [key, setKey] = useState(speechKey), [v, set] = useState(''), [kept, setKept] = useState<number | null>(null)
  useEffect(() => void recordings().then(setKept), [])
  const n = used(), hours = Math.floor(Math.max(0, LIMIT - n) / PER_HOUR)
  const save = () => {
    const k = v.trim()
    if (!k) return
    setSpeechKey(k); setKey(k); set('')
    if (onReady) { onClose(); onReady() } else toast('Zapisano klucz')
  }
  return (
    <Sheet title="Lektor" onClose={onClose}>
      {!key ? <form onSubmit={(e) => { e.preventDefault(); save() }}>
        <Group foot="Klucz do usługi Cloud Text-to-Speech z Twojego konta Google Cloud. Zostaje w tym telefonie. Google dostaje tylko tekst, którego słuchasz.">
          <label className="field"><input className="secret" aria-label="Klucz Google" placeholder="Klucz Google" value={v} autoComplete="off" autoCapitalize="off" spellCheck={false} enterKeyHint="done" onChange={(e) => set(e.target.value)} /></label>
        </Group>
        <button className="primary" type="submit">Zapisz klucz</button>
      </form> : <>
        <Group title="W tym miesiącu" foot="Lektor zatrzyma się przed końcem darmowego limitu Google. Nagrane fragmenty czyta dalej.">
          <Row title="Wykorzystane" value={`${n.toLocaleString('pl')} z ${LIMIT.toLocaleString('pl')} znaków`} />
          <Row title="Zostało" value={hours ? `około ${plural(hours, 'godzina', 'godziny', 'godzin')}` : 'mniej niż godzina'} />
        </Group>
        <Group foot="Usłyszane fragmenty zostają w telefonie, więc ponowne słuchanie nic nie zużywa.">
          <Row title="Nagrania" value={kept === null ? '' : kept ? bytes(kept) : 'Brak'} />
          {!!kept && <Row title="Usuń nagrania" danger onClick={async () => { if (await confirm('Usunąć nagrania lektora?', 'Ponowne słuchanie tych fragmentów zużyje znaki z limitu.', 'Usuń', true)) { await clearRecordings(); setKept(0) } }} />}
          <Row title="Usuń klucz" danger onClick={async () => { if (await confirm('Usunąć klucz Google?', 'Lektor przestanie pobierać nowe fragmenty. Klucz nadal będzie ważny w Google Cloud.', 'Usuń', true)) { setSpeechKey(''); setKey('') } }} />
        </Group>
      </>}
    </Sheet>
  )
}
