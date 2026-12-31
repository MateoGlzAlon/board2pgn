import { useState } from 'react'
import Icon from '../ui/Icon.jsx'
import { MAX_SPEED, MIN_SPEED, readSpeed, stepSpeed } from './speed.js'

// Not type=number: depending on the language of the browser it rejects the comma or the point.
export default function Speed({ value, max, onChange }) {
  const [draft, setDraft] = useState(null) // what is being typed
  const commit = (by = 0) => {
    const typed = draft === null ? value : readSpeed(draft, value, max)
    const next = by ? stepSpeed(typed, by, max) : typed
    setDraft(null)
    if (next !== value) onChange(next)
  }
  function onKeyDown(e) {
    const by = { ArrowUp: 1, ArrowDown: -1, Enter: 0 }[e.key]
    if (e.key === 'Escape') setDraft(null)
    if (by === undefined) return
    e.preventDefault()
    commit(by)
  }
  const arrow = (by, id, label, off) => (
    <button id={id} type="button" tabIndex={-1} aria-label={label} title={label} disabled={off} onMouseDown={e => e.preventDefault()} onClick={() => commit(by)}><Icon name={by > 0 ? 'plus' : 'minus'} /></button>
  )
  return (
    <div id="speed-box" title={max < MAX_SPEED ? `Speed. This browser cannot play this video above ${max}×` : `Speed, from ${MIN_SPEED}× to ${max}×`}>
      <input id="speed" type="text" inputMode="decimal" enterKeyHint="done" autoComplete="off" role="spinbutton" aria-label="Speed" aria-valuemin={MIN_SPEED} aria-valuemax={max} aria-valuenow={value} aria-valuetext={`${value}×`}
        value={draft ?? `${value}×`} onFocus={e => e.target.select()} onChange={e => setDraft(e.target.value)} onBlur={() => commit()} onKeyDown={onKeyDown} />
      {arrow(1, 'faster', 'Faster', value >= max)}
      {arrow(-1, 'slower', 'Slower', value <= MIN_SPEED)}
    </div>
  )
}
