import { useEffect, useMemo, useRef, useState } from 'react'
import Board from './Board.jsx'
import { buildPgn, chessAt } from './game.js'
import { useKeepFocus } from './useKeepFocus.js'

const NO_SQUARES = []

export default function Game({ game, status, notice, onPlay, onUndo, onDismiss, onDetails }) {
  const { moves } = game
  const panel = useRef(null)
  useKeepFocus(panel)
  const [viewPly, setViewPly] = useState(null) // null: follow the last move
  const ply = Math.min(viewPly ?? moves.length, moves.length)
  const live = ply === moves.length
  const goTo = n => setViewPly(n >= moves.length ? null : Math.max(0, n))

  const squares = notice?.squares ?? NO_SQUARES
  const { fits, others } = useMemo(() => {
    const touched = m => squares.includes(m.from) + squares.includes(m.to)
    const legal = chessAt(moves).moves({ verbose: true })
    return {
      fits: legal.filter(touched).sort((a, b) => touched(b) - touched(a)),
      others: legal.filter(m => !touched(m)),
    }
  }, [moves, squares])

  const play = san => { setViewPly(null); onPlay(san) }
  const undo = () => { setViewPly(null); onUndo() }

  return (
    <>
      <div id="game" ref={panel} tabIndex={-1}>
        <p id="status" role="status" data-state={status.state}>{status.text}</p>
        <div role="alert">
          {notice && <Notice notice={notice} fits={fits} onPlay={play} onDismiss={onDismiss} />}
        </div>
        <Board moves={moves} ply={ply} marked={live ? squares : NO_SQUARES} />
        <div className="row nav">
          <button id="first" aria-label="Go to the start" disabled={ply === 0} onClick={() => goTo(0)}>⏮︎</button>
          <button id="prev" disabled={ply === 0} onClick={() => goTo(ply - 1)}>Previous</button>
          <button id="next" disabled={live} onClick={() => goTo(ply + 1)}>Next</button>
          <button id="last" aria-label="Go to the last move" disabled={live} onClick={() => goTo(moves.length)}>⏭︎</button>
        </div>
      </div>
      <div id="record">
        <h2>Moves</h2>
        <MoveList moves={moves} ply={ply} onSelect={goTo} />
        <h2>Fix a move</h2>
        <div className="row">
          <button id="undo" disabled={!moves.length} onClick={undo}>Undo last move</button>
          <ManualMove key={moves.length} fits={fits} others={others} onPlay={play} />
        </div>
        <h2>Save</h2>
        <PgnForm game={game} onDetails={onDetails} />
      </div>
    </>
  )
}

function Notice({ notice, fits, onPlay, onDismiss }) {
  const doubt = notice.type === 'ambiguous'
  const options = doubt ? notice.options : fits.slice(0, 6).map(m => m.san)
  return (
    <div id="notice" data-type={notice.type}>
      <p>
        {doubt ? 'Which move was played?'
          : `No legal move explains the change on ${notice.squares.join(', ')}. Fix the board${
            options.length ? ', pick one of these moves, or find another under Fix a move.' : ' or pick the move under Fix a move.'}`}
      </p>
      <div className="row">
        {options.map(san => <button key={san} data-san={san} onClick={() => onPlay(san)}>{san}</button>)}
        <button className="quiet" onClick={onDismiss}>Dismiss</button>
      </div>
    </div>
  )
}

function MoveList({ moves, ply, onSelect }) {
  const list = useRef(null)
  useEffect(() => {
    const current = list.current?.querySelector('[aria-current]')
    if (current) list.current.scrollTop = current.offsetTop - list.current.clientHeight / 2
  }, [moves, ply])
  if (!moves.length) return <p className="hint">No moves yet.</p>
  const cell = i => moves[i] && (
    <button data-san={moves[i].san} aria-current={ply === i + 1 || undefined} onClick={() => onSelect(i + 1)}>{moves[i].san}</button>
  )
  return (
    <ol id="moves" ref={list}>
      {moves.map((_, i) => i % 2 === 0 && <li key={i}>{cell(i)}{cell(i + 1)}</li>)}
    </ol>
  )
}

function ManualMove({ fits, others, onPlay }) {
  const [san, setSan] = useState('')
  const over = !fits.length && !others.length
  const options = list => list.map(m => <option key={m.san} value={m.san}>{`${m.san} (${m.from}-${m.to})`}</option>)
  return (
    <span className="join">
      <select id="manual-move" aria-label="Move to add" value={san} disabled={over} onChange={e => setSan(e.target.value)}>
        <option value="">{over ? 'Game over' : 'Choose a move…'}</option>
        {fits.length > 0 && <optgroup label="Moves on the changed squares">{options(fits)}</optgroup>}
        {others.length > 0 && <optgroup label="Legal moves">{options(others)}</optgroup>}
      </select>
      <button id="add-move" disabled={!san} onClick={() => onPlay(san)}>Add</button>
    </span>
  )
}

function PgnForm({ game, onDetails }) {
  const field = id => ({ id, value: game[id], onChange: e => onDetails({ [id]: e.target.value }) })
  const download = e => {
    e.preventDefault()
    const url = URL.createObjectURL(new Blob([buildPgn(game)], { type: 'application/x-chess-pgn' }))
    Object.assign(document.createElement('a'), { href: url, download: `digichess-${game.date}.pgn` }).click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }
  return (
    <form id="pgn-form" onSubmit={download}>
      <label>White <input {...field('white')} autoComplete="off" placeholder="Optional" /></label>
      <label>Black <input {...field('black')} autoComplete="off" placeholder="Optional" /></label>
      <label>Result
        <select {...field('result')}>
          <option value="*">Not set</option>
          <option value="1-0">White wins (1-0)</option>
          <option value="0-1">Black wins (0-1)</option>
          <option value="1/2-1/2">Draw (½-½)</option>
        </select>
      </label>
      <button id="download" className="primary" disabled={!game.moves.length}>Download PGN</button>
    </form>
  )
}
