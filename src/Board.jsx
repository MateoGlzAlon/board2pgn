import { useState } from 'react'
import { chessAt } from './game.js'

// Pieces drawn for this project, in a 45x45 box.
const base = <path d="M10 34.5h25v5H10z" />
const SHAPES = {
  p: <><path d="M17 20.5h11l-2 2.5c.6 5 2.5 8.5 6 11.5H13c3.5-3 5.4-6.5 6-11.5z"/><circle cx="22.5" cy="14.5" r="6"/>{base}</>,
  r: <><path d="M12 8h5v4h3V8h5v4h3V8h5v9l-4 3.5 1.5 14h-16l1.5-14L12 17z"/><path className="line" d="M16 20.5h13"/>{base}</>,
  n: <><path d="M14 34.5c0-8.5 7.5-10 8-16-2.5 2-4.5 5-8.5 5-2.5 0-4.5-2.5-3-5L17 9.5l.5-5 4.5 3.5c9.5 1 12.5 9.5 10.5 26.5z"/><circle className="dot" cx="19" cy="13.5" r="1.3"/>{base}</>,
  b: <><path d="M22.5 9.5c6 4 9 8.5 9 14 0 4.5-2 8-5 11h-8c-3-3-5-6.5-5-11 0-5.5 3-10 9-14z"/><circle cx="22.5" cy="7" r="2.7"/><path className="line" d="M22.5 17v9M18 21.5h9"/>{base}</>,
  q: <><path d="M12.5 34.5 8 14l7.5 8L17 10.5l5.5 10.5L28 10.5 29.5 22l7.5-8-4.5 20.5z"/><circle cx="8" cy="12" r="2.3"/><circle cx="17" cy="8.5" r="2.3"/><circle cx="28" cy="8.5" r="2.3"/><circle cx="37" cy="12" r="2.3"/><path className="line" d="M13 29.5h19"/>{base}</>,
  k: <><path className="cross" d="M22.5 3.5v10M18.5 7h8"/><path d="M13.5 34.5C13 29 7.5 27.5 7.5 21.5c0-6.5 8.5-7.5 11.5-3 0-7 7-7 7 0 3-4.5 11.5-3.5 11.5 3 0 6-5.5 7.5-6 13z"/><path className="line" d="M22.5 20v9M13.5 29.5h18"/>{base}</>,
}

// `legal` moves can be played by pressing a piece and then a square: onPick gets the ones that fit
// (several for a promotion). The same moves are in the "Add a move" dialog, for the keyboard.
export default function Board({ moves, ply, marked, legal = [], onPick }) {
  const last = moves[ply - 1]
  const [picked, setPicked] = useState(null)
  const targets = legal.filter(m => m.from === picked)
  const press = square => {
    const chosen = targets.filter(m => m.to === square)
    setPicked(!chosen.length && square !== picked && legal.some(m => m.from === square) ? square : null)
    if (chosen.length) onPick(chosen)
  }
  const squares = chessAt(moves, ply).board().flatMap((row, y) => row.map((piece, x) => {
    const square = 'abcdefgh'[x] + (8 - y)
    const kind = marked?.includes(square) ? 'marked' : last?.from === square || last?.to === square ? 'last' : undefined
    return (
      <g key={square} data-square={square} className={kind} transform={`translate(${x * 45} ${y * 45})`}
        data-can={targets.some(m => m.to === square) || legal.some(m => m.from === square) || undefined} onClick={() => press(square)}>
        <rect className={(x + y) % 2 ? 'dark' : 'light'} width="45" height="45" />
        {kind && <rect className="tint" width="45" height="45" />}
        {square === picked && targets.length > 0 && <rect className="picked" width="45" height="45" />}
        {x === 0 && <text x="2" y="10">{8 - y}</text>}
        {y === 7 && <text x="37" y="43">{square[0]}</text>}
        {piece && <g className={`piece ${piece.color}`} data-piece={piece.color + piece.type}>{SHAPES[piece.type]}</g>}
        {targets.some(m => m.to === square) && <circle className="target" cx="22.5" cy="22.5" r={piece ? 20 : 7} data-capture={!!piece || undefined} />}
      </g>
    )
  }))
  return (
    <div id="board">
      <svg viewBox="0 0 360 360" role="img" aria-label={`Digital board${last ? `, last move ${last.from} to ${last.to}` : ''}`}>
        {squares}
      </svg>
    </div>
  )
}
