import { useEffect, useMemo, useRef, useState } from 'react'
import Board from './Board.jsx'
import Dialog from '../ui/Dialog.jsx'
import Grip from '../ui/Grip.jsx'
import Icon from '../ui/Icon.jsx'
import { buildPgn, chessAt, moveCount, NAMES, SIDES } from './game.js'
import { useKeepFocus } from '../ui/useKeepFocus.js'

export default function Game({ game, sizes, turn, lost, view, lookingBack, onView, onMove, onChange, onKeep, flipped, onFlip, onAdding, onPlay, onUndo, onDismiss, onDetails }) {
  const { moves } = game
  const panel = useRef(null)
  useKeepFocus(panel)
  const [saving, setSaving] = useState(false)
  const [adding, setAdding] = useState(null) // { change, warning } while a move is made by hand; change: it replaces the one on the board
  const [promotion, setPromotion] = useState(null) // the four moves to choose from
  const [escapes, setEscapes] = useState(0) // each Escape drops the picked piece
  const ply = Math.min(view ?? moves.length, moves.length)
  const live = ply === moves.length
  const atGap = !!moves[ply - 1]?.gap
  const goTo = (n, show = onView) => { setAdding(null); setPromotion(null); show(Math.max(0, n)) }

  useEffect(() => setPromotion(null), [moves])
  useEffect(() => {
    onAdding(!!adding)
    return () => onAdding(false)
  }, [!adding])
  useEffect(() => {
    const onKey = e => {
      if (e.key === 'Escape' && !e.target.closest('dialog')) { cancel(); setEscapes(n => n + 1) }
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
      if (step && !e.altKey && !e.metaKey && !e.ctrlKey && !e.target.closest('input, select, dialog')) goTo(ply + step)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  const chess = useMemo(() => chessAt(moves, ply), [moves, ply])
  const legal = useMemo(() => chess.moves({ verbose: true }), [chess])

  const play = san => { setAdding(null); setPromotion(null); onPlay(san, ply) }
  const add = () => {
    if (!live && !lookingBack) onView(moves.length)
    setAdding({})
  }
  const change = (n, stay) => { setPromotion(null); setAdding({ change: true }); onChange(n, stay) }
  function cancel() {
    setPromotion(null)
    if (adding?.change) onKeep()
    setAdding(null)
  }
  const warn = (from, to) => {
    const side = SIDES[chess.turn()], name = NAMES[chess.get(from).type]
    setAdding({ ...adding, warning: !to ? `It is ${side}'s turn. Move one of the ${side.toLowerCase()} pieces.`
      : `The ${name} cannot go from ${from} to ${to}: it is not a legal move.${chess.isCheck() ? ` ${side} is in check.` : ''} Try again.` })
  }

  return (
    <>
      <div id="game" ref={panel} tabIndex={-1}>
        <Board key={`${ply} ${escapes}`} moves={moves} ply={ply} legal={legal} turn={live || adding ? chess.turn() : undefined}
          adding={!!adding} flipped={flipped} onIllegal={warn}
          onPick={list => list.length > 1 ? setPromotion(list) : play(list[0].san)} />
        <Grip of="board" name="digital board" sizes={sizes} />
        <div className="nav" role="group" aria-label="Replay">
          <button id="first" aria-label="Go to the start" disabled={ply === 0} onClick={() => goTo(0)}><Icon name="first" /></button>
          <button id="prev" aria-label="Previous move" disabled={ply === 0} onClick={() => goTo(ply - 1)}><Icon name="back" /></button>
          <span id="position">{live ? 'Latest move' : ply === 0 ? 'Start' : atGap ? 'Missed moves' : `Move ${moveCount(chess)}, ${SIDES[chess.turn() === 'w' ? 'b' : 'w']}`}</span>
          <button id="next" aria-label="Next move" disabled={live} onClick={() => goTo(ply + 1)}><Icon name="next" /></button>
          <button id="last" aria-label="Go to the last move" disabled={live && !lookingBack} onClick={() => goTo(moves.length)}><Icon name="last" /></button>
          <button id="flip" aria-label="Rotate the digital board" title="Rotate the digital board" aria-pressed={flipped} onClick={onFlip}><Icon name="rotate" /></button>
        </div>
      </div>
      <div id="record">
        <div role="alert">
          {promotion ? <Choice type="question" text="Promote to which piece?" options={promotion.map(m => m.san)} onPlay={play} cancel="Cancel" onCancel={() => setPromotion(null)} />
            : adding ? <Choice type={adding.warning ? 'warning' : 'question'} cancel="Cancel" onCancel={cancel}
              text={adding.warning ?? (adding.change ? 'Make the move that was really played: drag the piece on the digital board.' : 'Drag a piece on the digital board, or press it and then its square.')} />
            : lost && !lookingBack && <Choice type="warning" text="The real board does not match. Put the pieces back or add the missing move." cancel="Ignore" onCancel={onDismiss} />}
        </div>
        <div id="moves-title"><h2>Moves</h2>{turn && <span className="hint">{turn}</span>}</div>
        <MoveList moves={moves} ply={ply} onSelect={n => goTo(n, onMove)} onChange={change} />
        <div id="actions">
          {lookingBack || !live || adding?.change ? <button id="change" disabled={!ply || atGap || !!adding} title="Change this move" onClick={() => change(ply, true)}><Icon name="edit" />Change</button>
            : <button id="undo" disabled={!moves.length || !live} onClick={onUndo}><Icon name="undo" />Undo</button>}
          <button id="open-add" disabled={!legal.length || !!adding} onClick={add}><Icon name="plus" />Add move</button>
          <button id="save" className="primary" disabled={!moves.length} onClick={() => setSaving(true)}><Icon name="download" />Save PGN</button>
        </div>
      </div>
      {saving && <Dialog title="Save the game" onClose={() => setSaving(false)}><PgnForm game={game} onDetails={onDetails} /></Dialog>}
    </>
  )
}

function Choice({ type, text, options = [], onPlay, cancel, onCancel }) {
  return (
    <div id="notice" data-type={type}>
      <p>{text}</p>
      <div className="row">
        {options.map(san => <button key={san} data-san={san} onClick={() => onPlay(san)}>{san}</button>)}
        <button className="quiet" onClick={onCancel}>{cancel}</button>
      </div>
    </div>
  )
}

function MoveList({ moves, ply, onSelect, onChange }) {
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
  if (!moves.length) return <p id="no-moves" className="hint">The moves appear here as you play.</p>
  const rows = [] // { number, cells: [white, black] } or { gap }, with positions in `moves`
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
  const cell = i => i === null ? <span key="none">…</span> : (
    <button key={i} data-san={moves[i].san} aria-current={ply === i + 1 || undefined} title={moves[i].gap ? undefined : 'Right-click to change this move'}
      onClick={() => onSelect(i + 1)} onContextMenu={moves[i].gap ? undefined : e => { e.preventDefault(); setMenu({ n: i + 1, x: e.clientX, y: e.clientY, from: e.currentTarget }) }}>{moves[i].san ?? 'Some moves were missed'}</button>
  )
  return (
    <>
      <ol id="moves" ref={list}>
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

function PgnForm({ game, onDetails }) {
  const field = id => ({ id, value: game[id], onChange: e => onDetails({ [id]: e.target.value }) })
  const download = () => {
    const url = URL.createObjectURL(new Blob([buildPgn(game)], { type: 'application/x-chess-pgn' }))
    Object.assign(document.createElement('a'), { href: url, download: `digichess-${game.date}.pgn` }).click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }
  return (
    <>
      <p>A PGN file opens in any chess program.</p>
      <form id="pgn-form" method="dialog" className="fields" onSubmit={download}>
        <label>White <input {...field('white')} autoComplete="off" placeholder="Name (optional)" /></label>
        <label>Black <input {...field('black')} autoComplete="off" placeholder="Name (optional)" /></label>
        <label>Result
          <select {...field('result')}>
            <option value="*">Not set</option>
            <option value="1-0">White wins (1-0)</option>
            <option value="0-1">Black wins (0-1)</option>
            <option value="1/2-1/2">Draw (½-½)</option>
          </select>
        </label>
        <div className="row end">
          <button type="button" onClick={e => e.target.closest('dialog').close()}>Cancel</button>
          <button id="download" className="primary"><Icon name="download" />Download PGN</button>
        </div>
      </form>
    </>
  )
}
