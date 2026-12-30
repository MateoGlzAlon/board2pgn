import picture from './board.webp'
import Board from '../game/Board.jsx'
import Icon from '../ui/Icon.jsx'
import { chessAt, moveCount } from '../game/game.js'
import { openingOf } from '../game/openings.js'
import Rooms from '../live/Rooms.jsx'
import Games, { dayOf } from './Games.jsx'

// The same position in the picture and on the digital board.
const EXAMPLE = [['e4'], ['e5'], ['Nf3'], ['Nc6'], ['Bc4'], ['Bc5'], ['c3'], ['Nf6'], ['d3', 'd2', 'd3']].map(([san, from, to]) => ({ san, from, to }))

export default function Home({ game, opening, room, names, onNames, games, onCamera, onResume, onCancel, onFile, onExample, onOpen, onDelete, onOpenGame, onDeleteGame, onImport, onExport }) {
  const count = game.moves.length && moveCount(chessAt(game.moves))
  const day = dayOf(game.date)
  return (
    <section id="home">
      <div id="intro">
        <h2>Film the board, keep the game</h2>
        <p>Play on your real chessboard. Board2PGN watches it through a camera, shows the moves live and saves them as a PGN file.</p>
        <div className="row">
          <button id="use-camera" className="primary" disabled={!!opening} onClick={onCamera}><Icon name="camera" />{opening === 'camera' ? 'Opening the camera…' : 'Use the camera'}</button>
          <span className="file">
            <input type="file" id="video-file" accept="video/*" disabled={!!opening} onChange={e => {
              const [file] = e.target.files
              if (file) onFile(file)
              e.target.value = ''
            }} />
            <label htmlFor="video-file"><Icon name="video" />{opening === 'file' ? 'Opening the video…' : 'Open a video'}</label>
          </span>
          {!opening || opening === 'example' ? <button id="open-example" className="quiet" disabled={!!opening} onClick={onExample}><Icon name="play" />{opening ? 'Loading the example…' : 'Try an example'}</button> : null}
          {opening && <button id="cancel-opening" className="quiet" onClick={onCancel}>Cancel</button>}
        </div>
        {room.room && <Rooms room={room.room} names={names} onNames={onNames} onLeave={room.stop} />}
        {count > 0 && (
          <div id="saved">
            <h3>Last game</h3>
            <p>{[day, `${count} ${count === 1 ? 'move' : 'moves'}`, openingOf(game.moves)].filter(Boolean).join(' · ')}</p>
            <div className="row">
              <button id="open-saved" onClick={onOpen}>View game</button>
              <button id="resume-camera" disabled={!!opening} onClick={onResume}>Continue with the camera</button>
              <button id="delete-saved" className="danger" disabled={!!opening} onClick={onDelete}>Delete</button>
            </div>
          </div>
        )}
        <h3>Before you start</h3>
        <ul>
          <li>Set up the pieces in the initial position</li>
          <li>Fix the camera so that it sees all 64 squares, best from above</li>
          <li>Do not move the camera or the board during the game</li>
        </ul>
        <p className="hint">The video stays on this device. It is never uploaded.</p>
      </div>
      <div id="example" aria-hidden="true">
        <svg viewBox="0 0 900 720">
          <image href={picture} width="900" height="720" />
          <path className="grid-shadow" d="M200 122 726 155 760 671 55 612z" /><path className="grid" d="M200 122 726 155 760 671 55 612z" />
        </svg>
        <Board moves={EXAMPLE} ply={EXAMPLE.length} />
      </div>
      <div id="more">
        {!room.room && room.info && <Rooms />}
        <Games games={games} openingOf={openingOf} onOpen={onOpenGame} onDelete={onDeleteGame} onImport={onImport} onExport={onExport} />
      </div>
    </section>
  )
}
