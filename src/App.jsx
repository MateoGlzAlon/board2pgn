import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { analyze, closeSource, openCamera, openFile, refine } from './capture.js'
import Game from './Game.jsx'
import { chessAt, loadGame, newGame, saveGame } from './game.js'
import { cornersFromUrl, validCorners } from './corners.js'
import Overlay, { CORNER_NAMES } from './Overlay.jsx'
import { useKeepFocus } from './useKeepFocus.js'

const same = (a, b) => JSON.stringify([a?.type, a?.options, a?.squares]) === JSON.stringify([b?.type, b?.options, b?.squares])

const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export default function App() {
  const [screen, setScreen] = useState('home') // home | calibrate | game
  const [source, setSource] = useState(null) // camera | file
  const [size, setSize] = useState(null)
  const [corners, setCorners] = useState([])
  const [refining, setRefining] = useState(false)
  const [flipped, setFlipped] = useState(null) // degrees the marked board is turned, or null if unknown
  const [game, setGame] = useState(loadGame)
  const [status, setStatus] = useState({ state: 'saved', text: '' })
  const [notice, setNotice] = useState(null) // unresolved ambiguous or illegal event
  const [paused, setPaused] = useState(false)
  const [error, setError] = useState('')
  const [cameras, setCameras] = useState({ cameras: [], cameraId: '' })

  const main = useRef(null)
  const video = useRef(null)
  const progress = useRef(null)
  const detector = useRef(null)
  const task = useRef(null) // AbortController of the opening or analysis in progress
  const fitting = useRef(null) // AbortController of the corner fit in progress
  const wait = useRef({ paused: false, notice: null }) // read by the loop without going through render

  useEffect(() => {
    const el = video.current
    return () => { task.current?.abort(); fitting.current?.abort(); closeSource(el) }
  }, [])

  useEffect(() => {
    try { saveGame(game) } catch {
      setError('This browser cannot save the game. Download the PGN before closing.')
    }
  }, [game])

  useEffect(() => { scrollTo(0, 0) }, [screen])
  useKeepFocus(main)

  const newTask = () => {
    task.current?.abort()
    task.current = new AbortController()
    return task.current.signal
  }
  const changePaused = value => { wait.current.paused = value; setPaused(value) }
  const changeNotice = value => {
    if (same(value, wait.current.notice)) return
    wait.current.notice = value
    setNotice(value)
  }
  const setMoves = moves => setGame(g => ({ ...g, moves }))

  function goHome(message = '') {
    task.current?.abort()
    fitting.current?.abort()
    closeSource(video.current)
    detector.current = null
    changeNotice(null)
    setSource(null)
    setError(message)
    setScreen('home')
  }

  // ---- open camera or file

  function sourceReady(kind) {
    const next = [video.current.videoWidth, video.current.videoHeight]
    const fromUrl = cornersFromUrl(location.search)
    const reuse = kind === 'camera' && String(game.size) === String(next)
    const initial = fromUrl ?? (reuse ? game.corners : [])
    setSource(kind)
    setSize(next)
    resetCorners(initial)
    if (fromUrl) start(kind, initial)
    else setScreen('calibrate')
  }

  async function chooseCamera(deviceId) {
    if (!navigator.mediaDevices) {
      return setError('Browsers only allow the camera over HTTPS or on localhost. Start with "npm run phone" and open the https address.')
    }
    setError('')
    const signal = newTask()
    closeSource(video.current)
    try {
      const found = await openCamera(video.current, deviceId, signal, () =>
        setError('The camera was disconnected. Go back to Home and open it again; your game is saved.'))
      if (signal.aborted) return
      setCameras(found)
      sourceReady('camera')
    } catch (e) {
      if (signal.aborted) return
      goHome(e.name === 'NotAllowedError' ? 'Camera access is blocked. Allow it in the browser settings and try again.'
        : e.name === 'NotFoundError' ? 'No camera found.'
        : e.name === 'NotReadableError' ? 'The camera is busy. Close any other app that is using it and try again.'
        : `Cannot open the camera (${e.name}).`)
    }
  }

  async function chooseFile(file) {
    if (game.moves.length && !confirm('The video starts a new game and deletes the saved one. Continue?')) return
    setError('')
    const signal = newTask()
    closeSource(video.current)
    try {
      await openFile(video.current, file)
      if (!signal.aborted) sourceReady('file')
    } catch {
      if (!signal.aborted) goHome('This browser cannot read that video. Try Chrome or Safari, or convert it to MP4 (H.264).')
    }
  }

  // ---- corners

  // A change by hand always wins over a fit still in progress.
  function changeCorners(value) {
    fitting.current?.abort()
    setRefining(false)
    setCorners(value)
  }

  function resetCorners(value) {
    changeCorners(value)
    setFlipped(null)
  }

  // Only the initial position can be fitted: the first frame of a video, or the camera before the first move.
  async function fitCorners(marked) {
    if (!validCorners(marked) || (source === 'file' ? video.current.currentTime > 0 : game.moves.length > 0)) return
    const { signal } = fitting.current = new AbortController()
    setRefining(true)
    try {
      const fit = await refine(video.current, marked, signal)
      if (signal.aborted) return
      setCorners(fit.corners)
      setFlipped(fit.flipped)
    } catch (e) { console.error(e) } // the marked corners still work
    if (!signal.aborted) setRefining(false)
  }

  function turnCorners() {
    changeCorners(corners.map((_, i) => corners[(i + flipped / 90) % 4]))
    setFlipped(0)
  }

  // ---- analysis

  function start(kind, points) {
    const signal = newTask()
    const { videoWidth, videoHeight } = video.current
    const base = kind === 'file' ? newGame() : game
    setGame({ ...base, corners: points, size: [videoWidth, videoHeight] })
    setError('')
    changeNotice(null)
    changePaused(false)
    setStatus({ state: 'stable', text: 'Watching the board…' })
    setScreen('game')
    const fail = e => {
      if (signal.aborted) return
      console.error(e)
      setStatus({ state: 'error', text: 'Analysis stopped' })
      setError(e.damagedAt == null ? 'An error stopped the analysis. Your moves are saved; press Recalibrate to start again.'
        : `The video is damaged at ${clock(e.damagedAt)}, so the analysis stopped there. The moves up to that point are saved.`)
    }
    try {
      const run = analyze({
        video: video.current,
        corners: points,
        moves: base.moves,
        signal,
        isWaiting: () => wait.current.paused || (kind === 'file' && wait.current.notice?.type === 'ambiguous'),
        onReply,
        onProgress: value => { if (progress.current) progress.current.value = value },
      })
      detector.current = run
      run.done.then(() => { if (!signal.aborted) setStatus({ state: 'finished', text: 'Video finished' }) }, fail)
    } catch (e) { fail(e) }
  }

  function onReply({ type, events, moves }) {
    if (type === 'fix') changeNotice(null)
    for (const e of events) {
      if (e.type === 'state') {
        setStatus(e.state === 'moving' ? { state: 'moving', text: 'Hand over the board' } : { state: 'stable', text: 'Ready' })
      } else changeNotice(e.type === 'move' ? null : e)
    }
    if (moves) setMoves(moves)
  }

  function calibrate() {
    task.current?.abort()
    detector.current = null
    changeNotice(null)
    setScreen('calibrate')
  }

  function recalibrate() {
    if (source === 'file' && game.moves.length && !confirm('The video will be analyzed again from the start and the moves will be deleted. Continue?')) return
    calibrate()
  }

  // Rotating the phone changes the video size, so the corners no longer apply.
  function onVideoResize() {
    const { videoWidth, videoHeight } = video.current
    if (source !== 'camera' || !videoWidth || (videoWidth === size[0] && videoHeight === size[1])) return
    setSize([videoWidth, videoHeight])
    resetCorners([])
    calibrate()
    setError('The picture rotated. Mark the corners again; your game is still saved.')
  }

  // ---- corrections

  function play(san) {
    if (detector.current) detector.current.play(san, game.moves.length)
    else {
      const { from, to } = chessAt(game.moves).move(san)
      setMoves([...game.moves, { san, from, to }])
    }
    changeNotice(null)
  }

  function undo() {
    if (detector.current) detector.current.undo()
    else setMoves(game.moves.slice(0, -1))
    changeNotice(null)
  }

  function openSaved() {
    setStatus({ state: 'saved', text: 'Saved game' })
    setScreen('game')
  }

  function deleteSaved() {
    if (confirm('Delete the saved game? It cannot be recovered.')) setGame(newGame())
  }

  return (
    <div className="app" data-screen={screen} data-source={source ?? 'none'} data-shape={size && size[0] > size[1] ? 'wide' : 'tall'}>
      <header>
        <h1>digichess</h1>
        {screen !== 'home' && <button id="go-home" className="quiet" onClick={() => goHome()}>Home</button>}
      </header>
      <main ref={main} tabIndex={-1}>
        {error && <p id="error" role="alert">{error}</p>}
        {screen === 'home' && (
          <Home moves={game.moves.length} onCamera={() => chooseCamera()} onFile={chooseFile} onOpen={openSaved} onDelete={deleteSaved} />
        )}
        <div id="work">
          {/* The video stays mounted on every screen: it is the source of the analysis. */}
          <div id="source">
            {screen === 'calibrate' && <CalibrationHelp corners={corners} refining={refining} {...cameras} source={source} onCamera={chooseCamera} />}
            <div id="stage" style={size && { '--ratio': size[0] / size[1] }}>
              <video id="video" ref={video} muted playsInline preload="auto" onResize={onVideoResize} />
              {size && screen !== 'home' && <Overlay size={size} corners={corners} editing={screen === 'calibrate'} onChange={changeCorners} onComplete={fitCorners} />}
            </div>
            {screen === 'calibrate' && flipped > 0 && (
              <div id="flipped" className="warning" role="alert">
                <p>The board looks turned: White does not seem to be on ranks 1 and 2.</p>
                <button id="turn-corners" onClick={turnCorners}>Turn the corners</button>
              </div>
            )}
            {screen === 'calibrate' && (
              <CalibrationActions size={size} corners={corners} setCorners={resetCorners} refining={refining} onStart={() => start(source, corners)} />
            )}
            {screen === 'game' && source && (
              <>
                {source === 'file' && <progress id="progress" ref={progress} max="1" aria-label="Video analyzed" />}
                <div className="row">
                  <button id="pause" disabled={['finished', 'error'].includes(status.state)} onClick={() => changePaused(!paused)}>{paused ? 'Resume' : 'Pause'}</button>
                  <button id="recalibrate" onClick={recalibrate}>Recalibrate</button>
                </div>
              </>
            )}
          </div>
          {screen === 'game' && (
            <Game game={game} status={status} notice={notice} onPlay={play} onUndo={undo}
              onDismiss={() => changeNotice(null)} onDetails={details => setGame(g => ({ ...g, ...details }))} />
          )}
        </div>
      </main>
    </div>
  )
}

function Home({ moves, onCamera, onFile, onOpen, onDelete }) {
  return (
    <section id="home">
      <h2>Film the board, keep the game</h2>
      <p>Rest the camera where it sees all 64 squares and leave it still. Start with the pieces in the initial position.</p>
      {moves > 0 && (
        <div id="saved" className="card">
          <p>You have a saved game with {moves} {moves === 1 ? 'move' : 'moves'}. If you use the camera, it continues from the last position.</p>
          <div className="row">
            <button id="open-saved" onClick={onOpen}>View game</button>
            <button id="delete-saved" className="danger" onClick={onDelete}>Delete and start over</button>
          </div>
        </div>
      )}
      <div className="row">
        <button id="use-camera" className="primary" onClick={onCamera}>Use the camera</button>
        <span className="file">
          <input type="file" id="video-file" accept="video/*" onChange={e => {
            const [file] = e.target.files
            if (file) onFile(file)
            e.target.value = ''
          }} />
          <label htmlFor="video-file">Open a video</label>
        </span>
      </div>
      <p className="hint">The video is analyzed on this device and is never uploaded.</p>
    </section>
  )
}

function CalibrationHelp({ corners, refining, cameras, cameraId, source, onCamera }) {
  const n = corners.length
  return (
    <>
      <h2>Mark the corners of the board</h2>
      <p id="corner-prompt" role="status">
        {n < 4 ? `Tap the outer corner of ${CORNER_NAMES[n]} (${n + 1} of 4).`
          : refining ? 'Fitting the grid to the board…'
          : validCorners(corners) ? 'Check that the grid lines up with the squares and that White is on ranks 1 and 2. Drag the corners to adjust it.'
          : 'The corners are crossed or reversed. The order is a8, h8, h1, a1.'}
      </p>
      {source === 'camera' && cameras.length > 1 && (
        <label id="camera-row">Camera{' '}
          <select id="camera-select" value={cameraId} onChange={e => onCamera(e.target.value)}>
            {cameras.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
      )}
    </>
  )
}

function CalibrationActions({ size: [w, h], corners, setCorners, refining, onStart }) {
  const placeAll = () => {
    const r = Math.min(w, h) * 0.35
    flushSync(() => setCorners([[-r, -r], [r, -r], [r, r], [-r, r]].map(([x, y]) => [w / 2 + x, h / 2 + y])))
    document.querySelector('.corner').focus()
  }
  return (
    <div className="row">
      <button id="start" className="primary" disabled={refining || !validCorners(corners)} onClick={onStart}>Start</button>
      {corners.length < 4 && <button id="place-corners" onClick={placeAll}>Place all four</button>}
      <button id="clear-corners" disabled={!corners.length} onClick={() => setCorners([])}>Clear corners</button>
    </div>
  )
}
