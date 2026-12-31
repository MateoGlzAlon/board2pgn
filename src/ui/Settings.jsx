import { setSetting, useSettings } from './settings.js'
import { playMove } from './sound.js'

const KEYS = [['← →', 'Move by move'], ['Home End', 'First and last move'], ['Space', 'Pause, play a saved game, or see a move of the video again'], ['F', 'Rotate the digital board'], ['A', 'Add a move'], ['S', 'Save the PGN'], ['Esc', 'Cancel']]

function Choice({ name, label, options, value, onChange }) {
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      {Object.entries(options).map(([key, text]) => (
        <label key={key}><input type="radio" name={name} value={key} checked={value === key} onChange={() => onChange(key)} />{text}</label>
      ))}
    </fieldset>
  )
}

export default function Settings() {
  const { theme, sound } = useSettings()
  return (
    <div id="settings">
      <Choice name="theme" label="Appearance" options={{ system: 'System', light: 'Light', dark: 'Dark' }} value={theme} onChange={v => setSetting('theme', v)} />
      <Choice name="sound" label="Sound of moves and warnings" options={{ off: 'Off', click: 'Click', voice: 'Voice' }} value={sound}
        onChange={v => { setSetting('sound', v); playMove('Nf3', v) }} />
      <div id="keys">
        <h3>Keyboard</h3>
        <dl>{KEYS.map(([key, text]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{text}</dd></div>)}</dl>
      </div>
    </div>
  )
}
