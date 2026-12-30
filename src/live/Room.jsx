import { useEffect, useMemo, useState } from 'react'
import Board from '../game/Board.jsx'
import { chessAt, turnText } from '../game/game.js'
import { openingOf } from '../game/openings.js'
import { dayOf } from '../home/Games.jsx'
import { nice } from '../share/address.js'
import { gameFromHash } from '../share/link.js'
import { Invite } from '../share/Share.jsx'
import Dialog from '../ui/Dialog.jsx'
import Header from '../ui/Header.jsx'
import Icon from '../ui/Icon.jsx'
import { relayInfo, watch } from './live.js'
import Viewer, { playersOf, RESULTS } from './Viewer.jsx'

// What comes from other devices is not to be trusted: a board that does not follow the rules is not shown.
function read(board, i) {
  try {
    const moves = board.moves.map(m => m.gap ? { gap: true, fen: m.fen, t: m.t } : { san: m.san, t: m.t })
    const chess = chessAt([])
    for (const m of moves) {
      if (m.gap) chess.load(m.fen)
      else { const { san, from, to } = chess.move(m.san); Object.assign(m, { san, from, to }) }
    }
    return { ...board, moves, turn: turnText(chess), title: playersOf(board, `Board ${i + 1}`) }
  } catch { return null }
}

const noteOf = board => !board.online ? 'Not connected' : { paused: 'Paused', finished: 'Finished' }[board.status]

function Card({ board, onOpen }) {
  const opening = useMemo(() => openingOf(board.moves), [board.moves])
  const last = board.moves.at(-1)?.san, note = noteOf(board)
  return (
    <li>
      <button className="card" data-online={board.online} onClick={onOpen} aria-label={`Follow ${board.title}`}>
        <Board id={null} moves={board.moves} ply={board.moves.length} />
        <span className="card-name">{board.title}</span>
        <span>{RESULTS[board.result] ?? board.turn}{last && <span className="hint"> · {last}</span>}</span>
        <span className="hint">{note ?? (opening || 'Live')}</span>
      </button>
    </li>
  )
}

// All the boards that share the code `room`. A phone that comes from the QR can watch, or add its own board.
export default function Room({ room }) {
  const [raw, setRaw] = useState(null)
  const [state, setState] = useState(null)
  const [info, setInfo] = useState()
  const [followed, setFollowed] = useState(null) // id of the board in big
  const [inviting, setInviting] = useState(false)
  useEffect(() => { relayInfo().then(setInfo, () => setInfo(null)) }, [])
  useEffect(() => watch({ room, onBoards: setRaw, onState: setState }), [room])
  useEffect(() => { document.title = `Room ${nice(room)} · Board2PGN` }, [room])

  const boards = useMemo(() => (raw ?? []).map(read).filter(Boolean), [raw])
  const one = boards.find(b => b.id === followed)
  useEffect(() => { scrollTo(0, 0) }, [followed])
  useEffect(() => {
    if (!one) return
    const onKey = e => { if (e.key === 'Escape' && !e.target.closest('dialog')) setFollowed(null) }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [!one])

  const big = () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen().catch(() => {})
  return (
    <div className="app" data-screen={one ? 'game' : 'room'} data-source="none" data-viewer>
      <Header>
        {one ? <button id="all-boards" onClick={() => setFollowed(null)}><Icon name="back" />All boards</button>
          : <a id="go-home" className="button" href="#"><Icon name="back" />Home</a>}
      </Header>
      <main tabIndex={-1}>
        {one ? <Viewer key={one.id} game={one} title={one.title} note={noteOf(one)} saveId={`${one.id}-${one.moves[0]?.t ?? 0}`} /> : (
          <div id="room">
            <div id="room-head">
              <div>
                <h2>Room {nice(room)}</h2>
                <p className="hint" role="status">{info === null ? 'This server cannot show rooms'
                  : state !== 'live' ? 'Connecting' : !boards.length ? 'Waiting for the first board' : boards.length === 1 ? '1 board' : `${boards.length} boards`}</p>
              </div>
              <div className="row">
                <a id="add-board" className="button primary" href={`#join=${room}`}><Icon name="plus" />Add my board</a>
                {boards.length > 0 && <button id="show-invite" onClick={() => setInviting(true)}><Icon name="qr" />Invite</button>}
                {document.fullscreenEnabled && <button id="big" aria-label="Full screen" title="Full screen" onClick={big}><Icon name="corners" /></button>}
              </div>
            </div>
            {boards.length > 0 ? <ul id="boards">{boards.map(b => <Card key={b.id} board={b} onOpen={() => setFollowed(b.id)} />)}</ul>
              : raw && info && (
                <div id="empty-room">
                  <p>The boards appear here when their games start. Whoever scans this code can watch, or add a board.</p>
                  <Invite room={room} address={info.address} />
                </div>
              )}
          </div>
        )}
      </main>
      {inviting && <Dialog closable title="Invite to the room" onClose={() => setInviting(false)}><Invite room={room} address={info?.address} /></Dialog>}
    </div>
  )
}

// A game that came inside a link.
export function Copy({ hash }) {
  const game = useMemo(() => gameFromHash(hash), [hash])
  useEffect(() => { document.title = game ? `${playersOf(game)} · Board2PGN` : 'Board2PGN' }, [game])
  return (
    <div className="app" data-screen={game ? 'game' : 'room'} data-source="none" data-viewer>
      <Header><a id="go-home" className="button" href="#"><Icon name="back" />Home</a></Header>
      <main tabIndex={-1}>
        {game ? <Viewer game={game} note={dayOf(game.date)} saveId={`link-${hash.slice(-16)}`} /> : (
          <div id="room">
            <h2>This link does not work</h2>
            <p>A part of it is missing. Ask for it again, or scan the code once more.</p>
          </div>
        )}
      </main>
    </div>
  )
}
