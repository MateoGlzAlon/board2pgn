import { useEffect, useRef, useState } from 'react'
import Icon from '../ui/Icon.jsx'

// The moves in pairs: { number, cells: [white, black] } or { gap, cells }, with positions in `moves`. null: Black moved first.
export function rowsOf(moves) {
  const rows = []
  let number = 1, black = false
  moves.forEach(({ gap, fen }, i) => {
    if (gap) {
      const fields = fen.split(' ')
      black = fields[1] === 'b'
      number = +fields[5]
      return rows.push({ gap, cells: [i] })
    }
    if (!black || !rows.length || rows.at(-1).gap) rows.push({ number, cells: black ? [null] : [] })
    rows.at(-1).cells.push(i)
    if (black) number++
    black = !black
  })
  return rows
}

const doubtful = m => !!m.doubt && !m.sure

// A right-click offers to change a move, only with `onChange`.
export default function MoveList({ moves, ply, empty = 'The moves appear here as you play', onSelect, onChange }) {
  const list = useRef(null)
  const [menu, setMenu] = useState(null) // { n, x, y, from } after a right-click on move number `n`
  useEffect(() => {
    const el = list.current
    if (!el) return
    const show = () => {
      const current = el.querySelector('[aria-current]')
      if (current) el.scrollTo(current.offsetLeft + (current.offsetWidth - el.clientWidth) / 2, current.offsetTop + (current.offsetHeight - el.clientHeight) / 2)
      else el.scrollTo(0, 0)
    }
    const observer = new ResizeObserver(show) // also runs at once; a question makes the list shorter
    observer.observe(el)
    return () => observer.disconnect()
  }, [moves, ply])
  if (!moves.length) return <p id="no-moves" className="hint">{empty}</p>
  const rows = rowsOf(moves)
  const cell = i => i === null ? <span key="none">…</span> : (
    <button key={i} data-san={moves[i].san} data-note={moves[i].note?.trim() ? true : undefined} data-doubt={doubtful(moves[i]) || undefined} aria-label={doubtful(moves[i]) ? `${moves[i].san}, worth checking` : undefined} aria-current={ply === i + 1 || undefined} title={moves[i].gap || !onChange ? undefined : doubtful(moves[i]) ? 'Worth checking: press it' : 'Right-click to change this move'}
      onClick={() => onSelect(i + 1)} onContextMenu={moves[i].gap || !onChange ? undefined : e => { e.preventDefault(); setMenu({ n: i + 1, x: e.clientX, y: e.clientY, from: e.currentTarget }) }}>{moves[i].san ?? 'Some moves were missed'}</button>
  )
  return (
    <>
      <ol id="moves" ref={list} translate="no">
        {rows.map(({ gap, number, cells }, i) => <li key={i} className={gap && 'gap'} data-number={number}>{cells.map(cell)}</li>)}
      </ol>
      {moves[menu?.n - 1]?.san && (
        <button id="move-menu" key={`${menu.n} ${menu.x} ${menu.y}`} autoFocus style={{ left: `min(${menu.x}px, 100vw - 180px)`, top: `min(${menu.y}px, 100dvh - 56px)` }}
          onMouseDown={e => e.preventDefault()} // Safari would take the focus away, and close it before the click
          onBlur={() => setMenu(null)} onClick={() => { setMenu(null); onChange(menu.n) }}
          onKeyDown={e => { e.stopPropagation(); if (e.key === 'Escape') menu.from.focus() }}>
          <Icon name="edit" />Change {moves[menu.n - 1].san}
        </button>
      )}
    </>
  )
}
