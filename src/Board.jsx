import { useState } from 'react'
import { chessAt } from './game.js'

// The usual "Cburnett" chess pieces, by Colin M.L. Burnett (BSD license, see public/NOTICE.txt), in a 45x45 box.
const SHAPES = {
  p: <path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z" />,
  r: <><path d="M9 39h27v-3H9zM12 36v-4h21v4zM14 29.5 12.5 32h20L31 29.5zM14 17v12.5h17V17zM11 14l3 3h17l3-3zM11 14V9h4v2h5V9h5v2h5V9h4v5z" /><path className="line" d="M12 35.5h21M13 31.5h19M14 29.5h17M14 17h17M11 14h23" /></>,
  n: <><path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" /><path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" /><path className="dot" d="M9.5 25.5a.5.5 0 1 1-1 0 .5.5 0 1 1 1 0zM14.933 15.75a.5 1.5 30 1 1-.866-.5.5 1.5 30 1 1 .866.5z" /></>,
  b: <><path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2zM15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z" /><circle cx="22.5" cy="8" r="2.5" /><path className="line" d="M17.5 26h10M15 30h15m-7.5-14.5v5M20 18h5" /></>,
  q: <><path d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5zM9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z" />{[[6, 12], [14, 9], [22.5, 8], [31, 9], [39, 12]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="2" />)}<path className="line" d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0" /></>,
  k: <><path className="cross" d="M22.5 11.63V6M20 8h5" /><path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5M12.5 37c5.5 3.5 14.5 3.5 20 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-2.5-7.5-12-10.5-16-4-3 6 6 10.5 6 10.5z" /><path className="line" d="M12.5 30c5.5-3 14.5-3 20 0M12.5 33.5c5.5-3 14.5-3 20 0M12.5 37c5.5-3 14.5-3 20 0" /></>,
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
        {y === 7 && <text x="39" y="43.5">{square[0]}</text>}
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
