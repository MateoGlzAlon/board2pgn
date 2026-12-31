import { useMemo } from 'react'
import { createPortal } from 'react-dom'
import Board from './Board.jsx'
import { chessAt, resultOf } from './game.js'
import { rowsOf } from './MoveList.jsx'
import { openingOf } from './openings.js'
import './sheet.css'

const RESULTS = { '1-0': '1 – 0', '0-1': '0 – 1', '1/2-1/2': '½ – ½' }

// The game on paper, like the sheets of a tournament. It is only seen when the page is printed.
export default function Sheet({ game }) {
  const { moves, white, black, whiteElo, blackElo, result, date } = game
  const rows = useMemo(() => rowsOf(moves), [moves])
  const chess = useMemo(() => chessAt(moves), [moves])
  const notes = moves.flatMap((m, i) => m.note?.trim() ? [{ i, text: m.note.trim() }] : [])
  const labels = new Map(rows.flatMap(({ number, cells }) => cells.map((i, side) => [i, `${number}${side ? '…' : '.'} ${moves[i]?.san}`])))
  return createPortal(
    <section id="sheet" aria-hidden="true">
      <header>
        {[['White', white, whiteElo], ['Black', black, blackElo], ['Date', date], ['Result', RESULTS[resultOf(chess, result)]], ['Opening', openingOf(moves)]].map(([label, value, elo]) => (
          <p key={label}><span>{label}</span> <b>{value}{elo && ` (${elo})`}</b></p>
        ))}
      </header>
      <ol translate="no">
        {rows.map(({ gap, number, cells }, i) => gap ? <li key={i} className="missed">Some moves were missed</li>
          : <li key={i}><span>{number}</span><span>{cells[0] === null ? '…' : moves[cells[0]].san}</span><span>{moves[cells[1]]?.san}</span></li>)}
      </ol>
      {notes.length > 0 && <div className="notes">{notes.map(({ i, text }) => <p key={i}><b translate="no">{labels.get(i)}</b> {text}</p>)}</div>}
      <div className="end"><Board id={null} moves={moves} ply={moves.length} /><p>Final position</p></div>
    </section>, document.body)
}
