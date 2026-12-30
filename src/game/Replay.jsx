import { useEffect, useState } from 'react'
import Icon from '../ui/Icon.jsx'
import { isBusy } from '../ui/keys.js'
import { moveCount, SIDES } from './game.js'

const PACE = 1200 // ms for each move while the game plays by itself

// The buttons under the board that go through the game. With `auto`, one of them plays it from here.
export default function Replay({ moves, ply, chess, lookingBack, adding, goTo, auto, flipped, onFlip }) {
  const live = ply === moves.length
  const [playing, setPlaying] = useState(false)
  useEffect(() => {
    if (!playing) return
    if (live || adding) return setPlaying(false)
    const timer = setTimeout(() => goTo(ply + 1), PACE)
    return () => clearTimeout(timer)
  }, [playing, ply, live, adding])
  const toggle = () => { if (!playing && live) goTo(0); setPlaying(!playing) }
  useEffect(() => {
    if (!auto || !moves.length) return
    const onKey = e => {
      if (e.key !== ' ' || adding || isBusy(e, true)) return
      e.preventDefault()
      toggle()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })
  const press = n => { setPlaying(false); goTo(n) }
  const text = live ? 'Latest move' : ply === 0 ? 'Start' : moves[ply - 1].gap ? 'Missed moves' : `Move ${moveCount(chess)}, ${SIDES[chess.turn() === 'w' ? 'b' : 'w']}`
  return (
    <div className="nav" role="group" aria-label="Replay">
      <button id="first" aria-label="Go to the start" disabled={ply === 0} onClick={() => press(0)}><Icon name="first" /></button>
      <button id="prev" aria-label="Previous move" disabled={ply === 0} onClick={() => press(ply - 1)}><Icon name="back" /></button>
      <span id="position">{text}</span>
      <button id="next" aria-label="Next move" disabled={live} onClick={() => press(ply + 1)}><Icon name="next" /></button>
      <button id="last" aria-label="Go to the last move" disabled={live && !lookingBack} onClick={() => press(moves.length)}><Icon name="last" /></button>
      {auto && (
        <button id="autoplay" aria-label={playing ? 'Stop playing the game' : 'Play the game'} title={playing ? 'Stop' : 'Play the game'} disabled={!moves.length}
          onClick={toggle}><Icon name={playing ? 'pause' : 'play'} /></button>
      )}
      <button id="flip" aria-label="Rotate the digital board" title="Rotate the digital board" aria-pressed={flipped} onClick={onFlip}><Icon name="rotate" /></button>
    </div>
  )
}
