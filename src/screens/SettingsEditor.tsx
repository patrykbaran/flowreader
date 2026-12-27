import { useState, type CSSProperties } from 'react'
import type { ReadingSettings, Theme } from '../core/types'
import { limits } from '../data/profiles'
import { men, women } from '../data/speech'
import { fontOf, fonts, themes } from '../reader/typography'
import { Group, Icon, Row, Segmented, SliderRow, Switch } from '../ui/kit'

type P = { value: ReadingSettings; onChange: (p: Partial<ReadingSettings>) => void; ownFonts?: boolean; english?: boolean; translated?: boolean }
const n = (v: number, d = 2) => v.toLocaleString('pl', { minimumFractionDigits: 0, maximumFractionDigits: d })
const pct = (v: number) => Math.round(v * 100) + '%'
const range = (k: keyof typeof limits) => ({ min: limits[k][0], max: limits[k][1] })

function Color({ title, value, onChange }: { title: string; value: string; onChange: (v: string) => void }) {
  return <Row title={title}><input type="color" className="color" aria-label={title} value={value} onChange={(e) => onChange(e.target.value)} /></Row>
}

export function TextPane({ value: s, onChange, ownFonts = true }: P) {
  const [more, setMore] = useState(false)
  const f = fontOf(s.font)
  return <>
    <div className="size">
      <button aria-label="Mniejszy tekst" disabled={s.size <= limits.size[0]} onClick={() => onChange({ size: Math.max(limits.size[0], s.size - 1) })}><span style={{ fontSize: 16 }}>A</span></button>
      <output aria-label="Rozmiar tekstu">{n(s.size, 1)}</output>
      <button aria-label="Większy tekst" disabled={s.size >= limits.size[1]} onClick={() => onChange({ size: Math.min(limits.size[1], s.size + 1) })}><span style={{ fontSize: 26 }}>A</span></button>
    </div>
    <div className="fonts" role="radiogroup" aria-label="Krój pisma">
      {fonts.filter((x) => x.id !== 'book' || ownFonts).map((x) => <button key={x.id} role="radio" aria-checked={x.id === s.font} onClick={() => onChange({ font: x.id })}><b style={{ fontFamily: x.css }}>Ag</b><small>{x.name}</small></button>)}
    </div>
    <Group>
      <SliderRow title="Interlinia" text={n(s.line)} value={s.line} {...range('line')} step={0.05} label="" onChange={(line) => onChange({ line })} />
      <SliderRow title="Odstępy między akapitami" text={n(s.para)} value={s.para} {...range('para')} step={0.1} label="" onChange={(para) => onChange({ para })} />
      <SliderRow title="Marginesy" text={n(s.margin, 0)} value={s.margin} {...range('margin')} step={2} label="" onChange={(margin) => onChange({ margin })} />
      <Row title="Wcięcia akapitów"><Switch label="Wcięcia akapitów" on={s.indent} onChange={(indent) => onChange({ indent })} /></Row>
      <Row title="Wyrównanie do obu stron"><Switch label="Wyrównanie do obu stron" on={s.align === 'justify'} onChange={(v) => onChange({ align: v ? 'justify' : 'left' })} /></Row>
    </Group>
    {!more ? <button className="link" onClick={() => setMore(true)}>Więcej opcji tekstu</button> : <Group>
      {f.variable && <SliderRow title="Grubość" text={n(s.weight, 0)} value={s.weight} {...range('weight')} step={10} label="" onChange={(weight) => onChange({ weight })} />}
      <SliderRow title="Odstępy między literami" text={pct(s.letter)} value={s.letter} {...range('letter')} step={0.005} label="" onChange={(letter) => onChange({ letter })} />
      <SliderRow title="Odstępy między wyrazami" text={pct(s.word)} value={s.word} {...range('word')} step={0.02} label="" onChange={(word) => onChange({ word })} />
      <Row title="Dzielenie wyrazów"><Switch label="Dzielenie wyrazów" on={s.hyphens} onChange={(hyphens) => onChange({ hyphens })} /></Row>
    </Group>}
  </>
}

const themeNames: [Theme, string][] = [['auto', 'Auto'], ['light', 'Jasny'], ['sepia', 'Sepia'], ['dark', 'Ciemny'], ['black', 'Czarny'], ['custom', 'Własny']]
export function ThemePane({ value: s, onChange }: P) {
  return <>
    <div className="themes" role="radiogroup" aria-label="Motyw">
      {themeNames.map(([id, name]) => {
        const c = id === 'custom' ? { bg: s.bg, text: s.text } : id === 'auto' ? null : themes[id]
        return <button key={id} role="radio" aria-checked={s.theme === id} onClick={() => onChange({ theme: id })}>
          <span className={c ? '' : 'half'} style={c ? ({ background: c.bg, color: c.text } as CSSProperties) : undefined}>Aa</span><small>{name}</small></button>
      })}
    </div>
    {s.theme === 'custom' && <Group><Color title="Kolor tekstu" value={s.text} onChange={(text) => onChange({ text })} /><Color title="Kolor tła" value={s.bg} onChange={(bg) => onChange({ bg })} /></Group>}
    <Group>
      <SliderRow title="Przyciemnienie" text={pct(s.dim)} value={s.dim} {...range('dim')} step={0.02} label="" onChange={(dim) => onChange({ dim })} />
      <Color title="Kolor zaznaczeń" value={s.accent} onChange={(accent) => onChange({ accent })} />
    </Group>
    <Group title="Na stronie">
      <Row title="Tytuł rozdziału u góry"><Switch label="Tytuł rozdziału u góry" on={s.header} onChange={(header) => onChange({ header })} /></Row>
      <div className="srow"><div><span>U dołu strony</span></div><Segmented label="U dołu strony" value={s.footer} options={[['none', 'Nic'], ['chapter', 'Strony do końca'], ['progress', 'Procent']]} onChange={(footer) => onChange({ footer })} /></div>
    </Group>
  </>
}

export function ClassicPane({ value: s, onChange, translated }: P) {
  return <Group foot={translated && s.flow === 'paged' ? 'Tłumaczenie działa w przewijaniu. Strony wrócą, gdy je wyłączysz.' : undefined}>
    <div className="srow"><Segmented label="Układ" value={s.flow} options={[['paged', 'Strony'], ['scroll', 'Przewijanie']]} onChange={(flow) => onChange({ flow })} /></div>
    {s.flow === 'paged' && <Row title="Dotknięcie krawędzi zmienia stronę"><Switch label="Dotknięcie krawędzi zmienia stronę" on={s.tapTurn} onChange={(tapTurn) => onChange({ tapTurn })} /></Row>}
  </Group>
}
export function AutoPane({ value: s, onChange }: P) {
  return <>
    <Group foot={s.autoAdaptive ? 'Dialogi i krótkie wiersze przesuwają się szybciej, gęsty tekst wolniej.' : undefined}>
      <SliderRow title="Tempo" text={`${s.autoWpm} słów/min`} value={s.autoWpm} min={40} max={600} step={1} label="" onChange={(autoWpm) => onChange({ autoWpm })} />
      <Row title="Dopasuj tempo do tekstu"><Switch label="Dopasuj tempo do tekstu" on={s.autoAdaptive} onChange={(autoAdaptive) => onChange({ autoAdaptive })} /></Row>
      <Row title="Przesunięcie w bok zmienia tempo"><Switch label="Przesunięcie w bok zmienia tempo" on={s.swipeSpeed} onChange={(swipeSpeed) => onChange({ swipeSpeed })} /></Row>
    </Group>
    <Group>
      <Row title="Obszar skupienia"><Switch label="Obszar skupienia" on={s.focus} onChange={(focus) => onChange({ focus })} /></Row>
      {s.focus && <>
        <SliderRow title="Wysokość" text={s.focusLines + (s.focusLines === 1 ? ' wiersz' : s.focusLines < 5 ? ' wiersze' : ' wierszy')} value={s.focusLines} {...range('focusLines')} step={1} label="" onChange={(focusLines) => onChange({ focusLines })} />
        <SliderRow title="Położenie" text={pct(s.focusPos)} value={s.focusPos} {...range('focusPos')} step={0.01} label="" onChange={(focusPos) => onChange({ focusPos })} />
        <SliderRow title="Przyciemnienie wokół" text={pct(s.focusDim)} value={s.focusDim} {...range('focusDim')} step={0.05} label="" onChange={(focusDim) => onChange({ focusDim })} />
      </>}
    </Group>
  </>
}
export function RsvpPane({ value: s, onChange }: P) {
  return <>
    <Group>
      <SliderRow title="Tempo" text={`${s.rsvpWpm} słów/min`} value={s.rsvpWpm} {...range('rsvpWpm')} step={5} label="" onChange={(rsvpWpm) => onChange({ rsvpWpm })} />
      <div className="srow"><div><span>Słowa naraz</span></div><Segmented label="Słowa naraz" value={String(s.rsvpWords) as '1' | '2' | '3'} options={[['1', '1'], ['2', '2'], ['3', '3']]} onChange={(v) => onChange({ rsvpWords: Number(v) })} /></div>
      <SliderRow title="Rozmiar słów" text={n(s.rsvpSize, 0)} value={s.rsvpSize} {...range('rsvpSize')} step={1} label="" onChange={(rsvpSize) => onChange({ rsvpSize })} />
      <Color title="Wyróżniona litera" value={s.orp} onChange={(orp) => onChange({ orp })} />
    </Group>
    <Group title="Rytm">
      <Row title="Dopasuj czas do długości słowa"><Switch label="Dopasuj czas do długości słowa" on={s.rsvpAdaptive} onChange={(rsvpAdaptive) => onChange({ rsvpAdaptive })} /></Row>
      <SliderRow title="Pauza po przecinku" text={`+${n(s.pauseComma, 1)} słowa`} value={s.pauseComma} {...range('pauseComma')} step={0.1} label="" onChange={(pauseComma) => onChange({ pauseComma })} />
      <SliderRow title="Pauza po zdaniu" text={`+${n(s.pauseSentence, 1)} słowa`} value={s.pauseSentence} {...range('pauseSentence')} step={0.1} label="" onChange={(pauseSentence) => onChange({ pauseSentence })} />
      <SliderRow title="Pauza po akapicie" text={`+${n(s.pausePara, 1)} słowa`} value={s.pausePara} {...range('pausePara')} step={0.1} label="" onChange={(pausePara) => onChange({ pausePara })} />
    </Group>
    <Group foot={s.ramp ? 'Tempo rośnie od wartości początkowej do ustawionej.' : undefined}>
      <Row title="Stopniowe przyspieszanie"><Switch label="Stopniowe przyspieszanie" on={s.ramp} onChange={(ramp) => onChange({ ramp })} /></Row>
      {s.ramp && <>
        <SliderRow title="Tempo początkowe" text={`${Math.round(s.rsvpWpm * s.rampFrom)} słów/min`} value={s.rampFrom} {...range('rampFrom')} step={0.05} label="" onChange={(rampFrom) => onChange({ rampFrom })} />
        <SliderRow title="Czas przyspieszania" text={s.rampSec < 60 ? `${s.rampSec} s` : `${n(s.rampSec / 60, 1)} min`} value={s.rampSec} {...range('rampSec')} step={10} label="" onChange={(rampSec) => onChange({ rampSec })} />
      </>}
    </Group>
    <Group>
      <Row title="Kontekst po zatrzymaniu"><Switch label="Kontekst po zatrzymaniu" on={s.context} onChange={(context) => onChange({ context })} /></Row>
      <Row title="Znaczniki punktu skupienia"><Switch label="Znaczniki punktu skupienia" on={s.guides} onChange={(guides) => onChange({ guides })} /></Row>
      <Row title="Przesunięcie w bok zmienia tempo"><Switch label="Przesunięcie w bok zmienia tempo" on={s.swipeSpeed} onChange={(swipeSpeed) => onChange({ swipeSpeed })} /></Row>
    </Group>
  </>
}
export function VoicePane({ value: s, onChange, english = true }: P) {
  const names = (label: string, list: string[]) => <optgroup label={label}>{list.map((x) => <option key={x}>{x}</option>)}</optgroup>
  return <>
    <Group>
      <SliderRow title="Tempo" text={`${n(s.voiceRate)}×`} value={s.voiceRate} {...range('voiceRate')} step={0.05} label="" onChange={(voiceRate) => onChange({ voiceRate })} />
      <Row title="Głos"><select className="pick" aria-label="Głos" value={s.voice} onChange={(e) => onChange({ voice: e.target.value })}>{names('Męskie', men)}{names('Żeńskie', women)}</select></Row>
      {english && <div className="srow"><div><span>Angielski</span></div><Segmented label="Angielski" value={s.english} options={[['en-US', 'Amerykański'], ['en-GB', 'Brytyjski']]} onChange={(english) => onChange({ english })} /></div>}
    </Group>
    <Group foot="Lektor czyta także przy zablokowanym ekranie."><Row title="Nie wygaszaj ekranu"><Switch label="Nie wygaszaj ekranu" on={s.voiceWake} onChange={(voiceWake) => onChange({ voiceWake })} /></Row></Group>
  </>
}
export function WakePane({ value: s, onChange }: P) {
  return <Group title="Nie wygaszaj ekranu"><div className="srow"><Segmented label="Nie wygaszaj ekranu" value={s.wake} options={[['playing', 'Gdy tekst płynie'], ['always', 'Zawsze'], ['never', 'Nigdy']]} onChange={(wake) => onChange({ wake })} /></div></Group>
}

/** Live preview that never needs a book. */
export function Preview({ s }: { s: ReadingSettings }) {
  const c = s.theme === 'custom' ? { bg: s.bg, text: s.text } : s.theme === 'auto' ? null : themes[s.theme]
  const [a, p, b] = ['c', 'z', 'ytanie']
  return <div className="preview" style={{ background: c?.bg ?? 'var(--fill)', color: c?.text ?? 'var(--fg)', fontFamily: fontOf(s.font).css, fontSize: s.size, fontWeight: s.weight, lineHeight: s.line, letterSpacing: s.letter + 'em', wordSpacing: s.word + 'em', textAlign: s.align === 'justify' ? 'justify' : 'start', paddingInline: Math.min(48, s.margin) }} aria-hidden>
    {s.mode === 'rsvp' ? <span className="preview-w" style={{ fontSize: Math.min(48, s.rsvpSize) }}>{a}<span style={{ color: s.orp }}>{p}</span>{b}</span> : 'Książki są jak ciche miejsca, do których zawsze można wrócić. Wystarczy otworzyć je na właściwej stronie.'}
  </div>
}
export { Icon }
