import { useEffect, useMemo, useRef, useState } from 'react'
import Board from './Board.jsx'
import Dialog from './Dialog.jsx'
import Icon from './Icon.jsx'
import { buildPgn, chessAt } from './game.js'
import { useKeepFocus } from './useKeepFocus.js'

const NO_SQUARES = []

export default function Game({ game, turn, notice, onPlay, onUndo, onDismiss, onDetails }) {
  const { moves } = game
  const panel = useRef(null)
  useKeepFocus(panel)
  const [dialog, setDialog] = useState(null) // add | save
  const [promotion, setPromotion] = useState(null) // the four moves to choose from
  const [escapes, setEscapes] = useState(0) // each Escape drops the picked piece
  const [viewPly, setViewPly] = useState(null) // null: follow the last move
  const ply = Math.min(viewPly ?? moves.length, moves.length)
  const live = ply === moves.length
  const goTo = n => setViewPly(n >= moves.length ? null : Math.max(0, n))

  useEffect(() => setPromotion(null), [moves])
  useEffect(() => {
    const onKey = e => {
      if (e.key === 'Escape' && !e.target.closest('dialog')) { setPromotion(null); setEscapes(n => n + 1) }
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
      if (step && !e.altKey && !e.metaKey && !e.ctrlKey && !e.target.closest('input, select, dialog')) goTo(ply + step)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  // With many squares changed, usually an arm or a moved board, pointing at them says nothing.
  const squares = notice?.squares?.length < 7 ? notice.squares : NO_SQUARES
  const { legal, fits, others } = useMemo(() => {
    const touched = m => squares.includes(m.from) + squares.includes(m.to)
    const legal = chessAt(moves).moves({ verbose: true })
    return {
      legal,
      fits: legal.filter(touched).sort((a, b) => touched(b) - touched(a)),
      others: legal.filter(m => !touched(m)),
    }
  }, [moves, squares])

  const play = san => { setViewPly(null); setPromotion(null); onPlay(san) }
  const undo = () => { setViewPly(null); onUndo() }

  return (
    <>
      <div id="game" ref={panel} tabIndex={-1}>
        <Board key={`${ply} ${escapes}`} moves={moves} ply={ply} marked={live ? squares : NO_SQUARES} legal={live ? legal : undefined}
          onPick={list => list.length > 1 ? setPromotion(list) : play(list[0].san)} />
        <div className="nav" role="group" aria-label="Replay">
          <button id="first" aria-label="Go to the start" disabled={ply === 0} onClick={() => goTo(0)}><Icon name="first" /></button>
          <button id="prev" aria-label="Previous move" disabled={ply === 0} onClick={() => goTo(ply - 1)}><Icon name="back" /></button>
          <span id="position">{live ? 'Latest move' : ply === 0 ? 'Start' : `Move ${Math.ceil(ply / 2)}, ${ply % 2 ? 'White' : 'Black'}`}</span>
          <button id="next" aria-label="Next move" disabled={live} onClick={() => goTo(ply + 1)}><Icon name="next" /></button>
          <button id="last" aria-label="Go to the last move" disabled={live} onClick={() => goTo(moves.length)}><Icon name="last" /></button>
        </div>
      </div>
      <div id="record">
        <div role="alert">
          {promotion ? <Choice type="ambiguous" text="Promote to which piece?" options={promotion.map(m => m.san)} onPlay={play} cancel="Cancel" onCancel={() => setPromotion(null)} />
            : notice && <Notice notice={notice} fits={fits} onPlay={play} onDismiss={onDismiss} />}
        </div>
        <div id="moves-title"><h2>Moves</h2>{turn && <span className="hint">{turn}</span>}</div>
        <MoveList moves={moves} ply={ply} onSelect={goTo} />
        <div id="actions">
          <button id="undo" disabled={!moves.length || !live} onClick={undo}><Icon name="undo" />Undo</button>
          <button id="open-add" disabled={!legal.length} onClick={() => setDialog('add')}><Icon name="plus" />Add move</button>
          <button id="save" className="primary" disabled={!moves.length} onClick={() => setDialog('save')}><Icon name="download" />Save PGN</button>
        </div>
      </div>
      {dialog === 'add' && (
        <Dialog title="Add a move" onClose={() => setDialog(null)}>
          <ManualMove moves={moves} fits={fits} others={others} onPlay={play} />
        </Dialog>
      )}
      {dialog === 'save' && <Dialog title="Save the game" onClose={() => setDialog(null)}><PgnForm game={game} onDetails={onDetails} /></Dialog>}
    </>
  )
}

function Notice({ notice, fits, onPlay, onDismiss }) {
  const doubt = notice.type === 'ambiguous'
  const options = doubt ? notice.options : fits.slice(0, 5).map(m => m.san)
  return (
    <Choice type={notice.type} options={options} onPlay={onPlay} cancel={doubt ? 'None of these' : 'Ignore'} onCancel={onDismiss}
      text={doubt ? 'Which move was played?'
        : `The real board does not match the digital one. Put the pieces back, or ${options.length ? 'choose the move that was played.' : 'add the missing move.'}`} />
  )
}

function Choice({ type, text, options, onPlay, cancel, onCancel }) {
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

function MoveList({ moves, ply, onSelect }) {
  const list = useRef(null)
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
  const cell = i => moves[i] && (
    <button data-san={moves[i].san} aria-current={ply === i + 1 || undefined} onClick={() => onSelect(i + 1)}>{moves[i].san}</button>
  )
  return (
    <ol id="moves" ref={list}>
      {moves.map((_, i) => i % 2 === 0 && <li key={i}>{cell(i)}{cell(i + 1)}</li>)}
    </ol>
  )
}

function ManualMove({ moves, fits, others, onPlay }) {
  const [choice, setChoice] = useState(null)
  const san = choice?.moves === moves ? choice.san : '' // the detector may add a move while the dialog is open
  const options = list => list.map(m => <option key={m.san} value={m.san}>{`${m.san} (${m.from}-${m.to})`}</option>)
  return (
    <>
      <p>You can also press a piece on the digital board and then the square it moves to.</p>
      <form method="dialog" className="fields" onSubmit={() => onPlay(san)}>
        <label>Move
          <select id="manual-move" value={san} onChange={e => setChoice({ moves, san: e.target.value })}>
            <option value="">Choose a move…</option>
            {fits.length > 0 && <optgroup label="Moves on the changed squares">{options(fits)}</optgroup>}
            {others.length > 0 && <optgroup label="Legal moves">{options(others)}</optgroup>}
          </select>
        </label>
        <div className="row end">
          <button type="button" onClick={e => e.target.closest('dialog').close()}>Cancel</button>
          <button id="add-move" className="primary" disabled={!san}>Add move</button>
        </div>
      </form>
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
