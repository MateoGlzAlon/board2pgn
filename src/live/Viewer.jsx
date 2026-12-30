import { useEffect, useMemo, useState } from 'react'
import Board from '../game/Board.jsx'
import { buildPgn, chessAt, loadGame, materialText, saveGame, turnText } from '../game/game.js'
import { keepGame } from '../game/library.js'
import MoveList from '../game/MoveList.jsx'
import { openingOf } from '../game/openings.js'
import Replay from '../game/Replay.jsx'
import CopyButton from '../ui/CopyButton.jsx'
import Grip, { useSizes } from '../ui/Grip.jsx'
import Icon from '../ui/Icon.jsx'
import { useMoveSound } from '../ui/sound.js'

export const playersOf = ({ white, black }, fallback = 'Unnamed game') => white || black ? `${white || 'White'} – ${black || 'Black'}` : fallback

export const RESULTS = { '1-0': 'White wins', '0-1': 'Black wins', '1/2-1/2': 'Draw' }

// One game that can be followed but not changed: a board of a room, or a copy that came in a link.
export default function Viewer({ game, title, note, saveId }) {
  const { moves } = game
  const sizes = useSizes()
  const [view, setView] = useState(null) // moves on the board; null: all, also the new ones
  const [flipped, setFlipped] = useState(false)
  const [saved, setSaved] = useState(null)
  const ply = Math.min(view ?? moves.length, moves.length)
  const chess = useMemo(() => chessAt(moves, ply), [moves, ply])
  const turn = useMemo(() => turnText(chessAt(moves)), [moves])
  const material = materialText(chess)
  const opening = useMemo(() => openingOf(moves), [moves])
  const goTo = n => setView(n >= moves.length ? null : Math.max(0, n))
  useMoveSound(moves)
  useEffect(() => setSaved(null), [moves])

  useEffect(() => {
    const onKey = e => {
      if (e.altKey || e.metaKey || e.ctrlKey || e.target.closest('input, select, dialog')) return
      if (e.key === 'ArrowLeft') goTo(ply - 1)
      if (e.key === 'ArrowRight') goTo(ply + 1)
      if (e.key === 'f') setFlipped(!flipped)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  function save() {
    try {
      const { white, black, result, date } = game
      const copy = { id: saveId, moves, white, black, result, date }
      if (loadGame().id === saveId) saveGame(copy) // it was saved before, and opened
      else keepGame(copy)
      setSaved('Saved')
    } catch { setSaved('Cannot save') }
  }

  return (
    <div id="work" {...sizes.props}>
      <div id="game">
        <Board moves={moves} ply={ply} flipped={flipped} />
        <Grip of="board" name="digital board" sizes={sizes} />
        <Replay moves={moves} ply={ply} chess={chess} goTo={goTo} auto flipped={flipped} onFlip={() => setFlipped(!flipped)} />
      </div>
      <div id="viewed">
        <h2>{title ?? playersOf(game)}</h2>
        <p role="status">{RESULTS[game.result] ?? turn}{note && <span className="hint"> · {note}</span>}</p>
        {(material || opening) && <p className="hint">{[material, opening].filter(Boolean).join(' · ')}</p>}
      </div>
      <div id="record">
        <div id="moves-title"><h2>Moves</h2></div>
        <MoveList moves={moves} ply={ply} empty="No moves yet" onSelect={goTo} />
        <div id="actions" data-count="2">
          <CopyButton id="copy-pgn" text={() => buildPgn(game)} disabled={!moves.length}>Copy PGN</CopyButton>
          <button id="keep" className="primary" disabled={!moves.length || !!saved} onClick={save}><Icon name={saved === 'Saved' ? 'check' : 'save'} /><span role="status">{saved ?? 'Save in my games'}</span></button>
        </div>
      </div>
    </div>
  )
}
