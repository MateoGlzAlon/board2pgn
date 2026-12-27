import { useEffect, useMemo, useRef, useState } from 'react'
import Board from './Board.jsx'
import { buildPgn, chessAt, spanish } from './game.js'

const NO_SQUARES = []

export default function Game({ game, status, notice, onPlay, onUndo, onDismiss, onDetails }) {
  const { moves } = game
  const [viewPly, setViewPly] = useState(null) // null: seguir la última jugada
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
      <div id="game">
        <p id="status" role="status" data-state={status.state}>{status.text}</p>
        <div role="alert">
          {notice && <Notice notice={notice} fits={fits} onPlay={play} onDismiss={onDismiss} />}
        </div>
        <Board moves={moves} ply={ply} marked={live ? squares : NO_SQUARES} />
        <div className="row nav">
          <button id="first" aria-label="Ir al principio" disabled={ply === 0} onClick={() => goTo(0)}>⏮︎</button>
          <button id="prev" disabled={ply === 0} onClick={() => goTo(ply - 1)}>Anterior</button>
          <button id="next" disabled={live} onClick={() => goTo(ply + 1)}>Siguiente</button>
          <button id="last" aria-label="Ir a la última jugada" disabled={live} onClick={() => goTo(moves.length)}>⏭︎</button>
        </div>
      </div>
      <div id="record">
        <h2>Jugadas</h2>
        <MoveList moves={moves} ply={ply} onSelect={goTo} />
        <h2>Corregir</h2>
        <div className="row">
          <button id="undo" disabled={!moves.length} onClick={undo}>Deshacer la última</button>
          <ManualMove key={moves.length} fits={fits} others={others} onPlay={play} />
        </div>
        <h2>Guardar</h2>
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
        {doubt ? '¿Qué jugada se ha hecho?'
          : `Ninguna jugada legal explica el cambio en ${notice.squares.join(', ')}. Corrige el tablero${
            options.length ? ', elige una de estas jugadas o busca otra en Corregir.' : ' o elige la jugada en Corregir.'}`}
      </p>
      <div className="row">
        {options.map(san => <button key={san} data-san={san} onClick={() => onPlay(san)}>{spanish(san)}</button>)}
        <button className="quiet" onClick={onDismiss}>Descartar</button>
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
  if (!moves.length) return <p className="hint">Aún no hay jugadas.</p>
  const cell = i => moves[i] && (
    <button data-san={moves[i].san} aria-current={ply === i + 1 || undefined} onClick={() => onSelect(i + 1)}>{spanish(moves[i].san)}</button>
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
  const options = list => list.map(m => <option key={m.san} value={m.san}>{`${spanish(m.san)} (${m.from}-${m.to})`}</option>)
  return (
    <span className="join">
      <select id="manual-move" aria-label="Jugada a mano" value={san} disabled={over} onChange={e => setSan(e.target.value)}>
        <option value="">{over ? 'Partida terminada' : 'Jugada a mano…'}</option>
        {fits.length > 0 && <optgroup label="Tocan las casillas del aviso">{options(fits)}</optgroup>}
        {others.length > 0 && <optgroup label="Jugadas legales">{options(others)}</optgroup>}
      </select>
      <button id="add-move" disabled={!san} onClick={() => onPlay(san)}>Añadir</button>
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
      <label>Blancas <input {...field('white')} autoComplete="off" placeholder="Opcional" /></label>
      <label>Negras <input {...field('black')} autoComplete="off" placeholder="Opcional" /></label>
      <label>Resultado
        <select {...field('result')}>
          <option value="*">Sin indicar</option>
          <option value="1-0">Ganan blancas (1-0)</option>
          <option value="0-1">Ganan negras (0-1)</option>
          <option value="1/2-1/2">Tablas (½-½)</option>
        </select>
      </label>
      <button id="download" className="primary" disabled={!game.moves.length}>Descargar PGN</button>
    </form>
  )
}
