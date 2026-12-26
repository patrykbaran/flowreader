import { useState } from 'react'
import type { Profile, ReadingSettings } from '../core/types'
import { setApp } from '../core/db'
import { base, createProfile, deleteProfile, duplicateProfile, orderProfiles, saveProfile } from '../data/profiles'
import { confirm, Group, Icon, IconButton, prompt, Row, Segmented, Sheet } from '../ui/kit'
import { AutoPane, ClassicPane, Preview, RsvpPane, TextPane, ThemePane, VoicePane, WakePane } from './SettingsEditor'

const modeName = { classic: 'Klasyczny', auto: 'Autoscroll', rsvp: 'RSVP', voice: 'Lektor' }
export const describe = (s: ReadingSettings) => (s.mode === 'auto' ? `Autoscroll, ${s.autoWpm} słów/min` : s.mode === 'rsvp' ? `RSVP, ${s.rsvpWpm} słów/min` : s.mode === 'voice' ? `Lektor, ${s.voice}` : s.flow === 'paged' ? 'Klasyczny, strony' : 'Klasyczny, przewijanie')

export function ProfileEditor({ profile, isDefault, onClose, onSave }: { profile: Profile; isDefault: boolean; onClose: () => void; onSave?: (p: Profile) => void }) {
  const [p, set] = useState(profile)
  const [tab, setTab] = useState<'text' | 'theme' | 'mode'>('text')
  const save = (x: Profile) => { set(x); onSave?.(x); void saveProfile(x) }
  const s = p.settings, change = (d: Partial<ReadingSettings>) => save({ ...p, settings: { ...s, ...d } })
  return (
    <Sheet title={p.name} onClose={onClose} tall action={<button className="act" onClick={async () => { const name = await prompt('Nazwa profilu', p.name); if (name) save({ ...p, name }) }}>Zmień nazwę</button>}
      head={<div className="head-pad"><Preview s={s} /><Segmented label="Ustawienia profilu" value={tab} options={[['text', 'Tekst'], ['theme', 'Wygląd'], ['mode', 'Tryb']]} onChange={setTab} /></div>}>
      {tab === 'text' && <TextPane value={s} onChange={change} />}
      {tab === 'theme' && <ThemePane value={s} onChange={change} />}
      {tab === 'mode' && <>
        <Group title="Tryb czytania"><div className="srow"><Segmented label="Tryb czytania" value={s.mode} options={[['classic', modeName.classic], ['auto', modeName.auto], ['rsvp', modeName.rsvp], ['voice', modeName.voice]]} onChange={(mode) => change({ mode })} /></div></Group>
        {s.mode === 'classic' ? <ClassicPane value={s} onChange={change} /> : s.mode === 'auto' ? <AutoPane value={s} onChange={change} /> : s.mode === 'voice' ? <VoicePane value={s} onChange={change} /> : <RsvpPane value={s} onChange={change} />}
        {s.mode !== 'voice' && <WakePane value={s} onChange={change} />}
      </>}
      <Group>
        <Row title={isDefault ? 'Profil domyślny' : 'Ustaw jako domyślny'} onClick={isDefault ? undefined : () => void setApp({ defaultProfile: p.id })}>{isDefault && <Icon name="check" size={18} w={2.2} />}</Row>
        <Row title="Duplikuj" onClick={() => { void duplicateProfile(p); onClose() }} />
        <Row title="Usuń profil" danger onClick={async () => { if (await confirm(`Usunąć profil „${p.name}”?`, 'Książki i postępy pozostaną bez zmian.', 'Usuń', true) && (await deleteProfile(p.id))) onClose() }} />
      </Group>
    </Sheet>
  )
}

/** Shared by Settings and by the reader's profile panel. */
export function ProfileList({ profiles, active, defaultId, onPick }: { profiles: Profile[]; active?: string; defaultId: string; onPick?: (p: Profile) => void }) {
  const [edit, setEdit] = useState<string | null>(null), [sorting, setSorting] = useState(false)
  const editing = profiles.find((p) => p.id === edit)
  const move = (i: number, d: number) => { const ps = [...profiles]; const [x] = ps.splice(i, 1); ps.splice(i + d, 0, x); void orderProfiles(ps) }
  return <>
    <Group>
      {profiles.map((p, i) => <div className="prow" key={p.id}>
        <Row title={p.name} sub={describe(p.settings) + (p.id === defaultId ? ' · domyślny' : '')} onClick={sorting ? undefined : () => (onPick ? onPick(p) : setEdit(p.id))} chevron={!onPick && !sorting}>
          {active === p.id && !sorting && <Icon name="check" size={18} w={2.2} />}
        </Row>
        {sorting && <span className="sort"><button aria-label={`Przesuń ${p.name} wyżej`} disabled={!i} onClick={() => move(i, -1)}><Icon name="down" size={18} /></button><button aria-label={`Przesuń ${p.name} niżej`} disabled={i === profiles.length - 1} onClick={() => move(i, 1)}><Icon name="down" size={18} /></button></span>}
        {onPick && !sorting && <IconButton icon="more" label={`Edytuj ${p.name}`} onClick={() => setEdit(p.id)} />}
      </div>)}
    </Group>
    <div className="links"><button className="link" onClick={async () => { const n = await prompt('Nowy profil', '', 'Utwórz'); if (n) setEdit((await createProfile(n, base)).id) }}>Nowy profil</button><button className="link" onClick={() => setSorting(!sorting)}>{sorting ? 'Gotowe' : 'Zmień kolejność'}</button></div>
    {editing && <ProfileEditor profile={editing} isDefault={editing.id === defaultId} onClose={() => setEdit(null)} />}
  </>
}
