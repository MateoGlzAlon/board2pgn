import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { analyze, closeSource, MAX_SPEED, openCamera, openFile, refine } from './capture.js'
import Board from './Board.jsx'
import Dialog from './Dialog.jsx'
import Game from './Game.jsx'
import Home from './Home.jsx'
import Icon from './Icon.jsx'
import { chessAt, loadGame, newGame, saveGame, turnText } from './game.js'
import { cornersFromUrl, orderCorners, turnCorners, validCorners } from './corners.js'
import Overlay from './Overlay.jsx'
import { useKeepFocus } from './useKeepFocus.js'

const same = (a, b) => JSON.stringify([a?.type, a?.options, a?.squares]) === JSON.stringify([b?.type, b?.options, b?.squares])

const speeds = Array.from({ length: MAX_SPEED }, (_, i) => <option key={i} value={i + 1}>{i + 1}×</option>)

const HIDDEN = 10000 // ms of video without a calm board or a new move before saying so; hands take up to 7.5 s in the samples

const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export default function App() {
  const [screen, setScreen] = useState('home') // home | calibrate | game
  const [source, setSource] = useState(null) // camera | file
  const [size, setSize] = useState(null)
  const [corners, setCorners] = useState([])
  const [refining, setRefining] = useState(false)
  const [rough, setRough] = useState(false) // the app placed the corners: they still have to be dragged and fitted
  const [opening, setOpening] = useState(null) // camera | file, while it opens
  const [resume, setResume] = useState(false) // go on with the current game instead of a new one; 'saved': its position is still to be confirmed
  const [adding, setAdding] = useState(false) // a move is being made by hand on the digital board
  const [question, setQuestion] = useState(null) // { title, text, action, onYes } waiting for a confirmation
  const [game, setGame] = useState(loadGame)
  const [status, setStatus] = useState({ state: 'saved', text: '' })
  const [view, setView] = useState(null) // number of moves on the digital board; null: all, also the new ones
  const [at, setAt] = useState(null) // second of the video shown while looking back; the analysis waits
  const [notice, setNotice] = useState(null) // unresolved ambiguous or illegal event
  const [paused, setPaused] = useState(false)
  const [speed, setSpeed] = useState(1) // of a video, from 1 to MAX_SPEED; slower if this device cannot keep up
  const [limit, setLimit] = useState(MAX_SPEED) // the fastest this browser can play the open video
  const [error, setError] = useState('')
  const [cameras, setCameras] = useState({ cameras: [], cameraId: '' })

  const main = useRef(null)
  const video = useRef(null)
  const progress = useRef(null)
  const time = useRef(null)
  const analyzed = useRef(0) // part of the video already analyzed, from 0 to 1
  const detector = useRef(null)
  const hidden = useRef(null) // { moving, ms, t, told }: for how long the board has not been seen
  const task = useRef(null) // AbortController of the opening or analysis in progress
  const fitting = useRef(null) // AbortController of the corner fit in progress
  const wait = useRef({ paused: false, notice: null, adding: false, speed: 1 }) // read by the loop without going through render

  useEffect(() => {
    const el = video.current
    return () => { task.current?.abort(); fitting.current?.abort(); closeSource(el) }
  }, [])

  useEffect(() => {
    if (game.fresh) return // the saved game is only replaced by the first move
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
  const changeSpeed = value => { wait.current.speed = value; setSpeed(value) }
  const changeNotice = value => {
    if (same(value, wait.current.notice)) return
    wait.current.notice = value
    setNotice(value)
  }
  // The detector does not know when the moves it was given were played, so those keep their time.
  const setMoves = moves => setGame(g => {
    let n = 0
    while (n < moves.length && g.moves[n]?.san === moves[n].san && g.moves[n]?.fen === moves[n].fen) n++
    return { ...g, moves: [...g.moves.slice(0, n), ...moves.slice(n)], fresh: false }
  })
  const showTime = value => {
    if (!progress.current) return
    const { duration } = video.current
    progress.current.value = value
    progress.current.style.setProperty('--analyzed', analyzed.current)
    time.current.textContent = `${clock(value * duration)} / ${clock(duration)}`
  }

  function goHome(message = '') {
    task.current?.abort()
    fitting.current?.abort()
    closeSource(video.current)
    detector.current = null
    changeNotice(null)
    setView(null)
    setAt(null)
    setSource(null)
    setOpening(null)
    setGame(g => g.fresh ? loadGame() : g)
    setError(message)
    setScreen('home')
  }

  // ---- open camera or file

  function sourceReady(kind, goOn) {
    const next = [video.current.videoWidth, video.current.videoHeight]
    const fromUrl = cornersFromUrl(location.search)
    const reuse = kind === 'camera' && String(game.size) === String(next)
    const initial = fromUrl ?? (reuse ? game.corners : [])
    setSource(kind)
    setSize(next)
    setResume(goOn)
    setOpening(null)
    changeCorners(initial)
    if (fromUrl) start(kind, initial, goOn)
    else setScreen('calibrate')
  }

  // A new game replaces the saved one, but only when the new analysis starts.
  function askToReplace(onYes) {
    if (!game.moves.length) return onYes()
    setQuestion({ title: 'Start a new game?', text: 'Its first move replaces your saved game. Download the PGN first if you want to keep it.', action: 'Start a new game', onYes })
  }

  async function chooseCamera(deviceId, goOn) {
    if (!navigator.mediaDevices) {
      return setError('Browsers only allow the camera on secure pages. Open the address that starts with https:// instead.')
    }
    setError('')
    setOpening('camera')
    const signal = newTask()
    closeSource(video.current)
    try {
      const found = await openCamera(video.current, deviceId, signal, () =>
        setError('The camera was disconnected. Go back to Home and open it again; your game is saved.'))
      if (signal.aborted) return
      setCameras(found)
      sourceReady('camera', goOn)
    } catch (e) {
      if (signal.aborted) return
      goHome(e.name === 'NotAllowedError' ? 'Camera access is blocked. Allow it in the browser settings and try again.'
        : e.name === 'NotFoundError' ? 'No camera found.'
        : e.name === 'NotReadableError' ? 'The camera is busy. Close any other app that is using it and try again.'
        : `Cannot open the camera (${e.name}).`)
    }
  }

  async function chooseFile(file) {
    setError('')
    setOpening('file')
    setLimit(MAX_SPEED)
    const signal = newTask()
    closeSource(video.current)
    try {
      await openFile(video.current, file)
      if (!signal.aborted) sourceReady('file', false)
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
    if (Array.isArray(value) && value.length < 4) setRough(false)
  }

  // Only the initial position can be fitted: the first frame of a video, or the camera before the first move.
  // After going to 0, Chrome may report 0.0001.
  const canFit = () => source === 'file' ? video.current.currentTime < 0.1 : !(resume && game.moves.length)

  // The four corners are marked, in any order: sort them, snap them to the grid and turn them so that White is on ranks 1 and 2.
  async function completeCorners(points) {
    const marked = orderCorners(points, !canFit() && String(game.size) === String(size) && validCorners(game.corners) ? game.corners : null)
    changeCorners(marked)
    setRough(false)
    if (!validCorners(marked) || !canFit()) return
    const { signal } = fitting.current = new AbortController()
    setRefining(true)
    try {
      const fit = await refine(video.current, marked, signal)
      if (signal.aborted) return
      setCorners(turnCorners(fit.corners, (fit.flipped ?? 0) / 90))
    } catch (e) { console.error(e) } // the marked corners still work
    if (!signal.aborted) setRefining(false)
  }

  // ---- analysis

  // The detector believes the position it is given, so a board set up differently would mix two games.
  function askToStart() {
    const go = () => start(source, corners, resume)
    if (resume !== 'saved' || !game.moves.length) return go()
    setQuestion({ title: 'Are the real pieces placed like this?', text: 'If not, set them up like this first.', moves: game.moves, action: 'Yes, continue', onYes: go })
  }

  function start(kind, points, goOn) {
    const { videoWidth, videoHeight } = video.current
    const { white, black, result } = game
    const base = !goOn ? { ...newGame(), fresh: true }
      : kind === 'camera' ? game : { ...newGame(), white, black, result, fresh: true } // a video starts again
    setResume(true)
    changePaused(false)
    run(kind, { ...base, corners: points, size: [videoWidth, videoHeight] })
  }

  // Analyzes from second `from`, when the real board already shows the moves of `base`.
  function run(kind, base, from = 0) {
    const signal = newTask()
    setGame(base)
    setView(null)
    setAt(null)
    setError('')
    changeNotice(null)
    setStatus({ state: 'stable', text: '' })
    hidden.current = { moving: false, ms: 0, t: from * 1000, told: false }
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
        corners: base.corners,
        moves: base.moves,
        from,
        signal,
        isWaiting: () => wait.current.paused || wait.current.adding || (kind === 'file' && wait.current.notice?.type === 'ambiguous'),
        getSpeed: () => wait.current.speed,
        onLimit: value => { setLimit(value); changeSpeed(value) },
        onReply,
        onProgress: value => {
          analyzed.current = value
          showTime(value)
        },
      })
      detector.current = run
      run.done.then(() => { if (!signal.aborted) setStatus({ state: 'finished', text: 'Video finished' }) }, fail)
    } catch (e) { fail(e) }
  }

  function onReply({ type, t, events, moves }) {
    if (type === 'fix') changeNotice(null)
    else watchHidden(t, events)
    for (const e of events) if (e.type !== 'state') changeNotice(['move', 'gap'].includes(e.type) ? null : e)
    if (moves) setMoves(moves)
  }

  // Hands come and go all the time, and moves are found under them: only a long time without seeing the board matters.
  function watchHidden(t, events) {
    const h = hidden.current
    for (const e of events) if (e.type === 'state') h.moving = e.state === 'moving'
    h.ms = h.moving && !events.some(e => ['move', 'gap'].includes(e.type)) ? h.ms + Math.min(t - h.t, 1000) : 0 // a pause does not count
    h.t = t
    const told = h.ms > HIDDEN
    if (told !== h.told) setStatus(told ? { state: 'hidden', text: 'Cannot see the board' } : { state: 'stable', text: '' })
    h.told = told
  }

  function calibrate() {
    task.current?.abort()
    detector.current = null
    changeNotice(null)
    setView(null)
    setAt(null)
    setScreen('calibrate')
  }

  function recalibrate() {
    if (source === 'camera' || !game.moves.length) return calibrate()
    setQuestion({ title: 'Analyze the video again?', text: 'It starts from the beginning and the moves found so far are deleted.', action: 'Start again', onYes: calibrate })
  }

  // Rotating the phone changes the video size, so the corners no longer apply.
  function onVideoResize() {
    const { videoWidth, videoHeight } = video.current
    if (source !== 'camera' || !videoWidth || (videoWidth === size[0] && videoHeight === size[1])) return
    setSize([videoWidth, videoHeight])
    changeCorners([])
    calibrate()
    setError('The picture rotated. Mark the corners again; your game is still saved.')
  }

  // ---- looking back

  // Shows the board after `ply` moves and, in a video, the picture of that moment. The moves found later stay.
  function lookAt(ply, seconds) {
    const last = ply >= game.moves.length
    if (source !== 'file') return setView(last ? null : ply)
    const to = seconds ?? (last ? null : (game.moves[ply - 1]?.t ?? 0) / 1000)
    setView(to === null ? null : ply)
    setAt(to)
    detector.current?.look(to)
    showTime(to === null ? analyzed.current : to / video.current.duration)
  }

  function onSeek(value) {
    if (value >= analyzed.current) return lookAt(game.moves.length)
    const seconds = value * video.current.duration
    const next = game.moves.findIndex(m => m.t > seconds * 1000)
    lookAt(next < 0 ? game.moves.length : next, seconds)
  }

  function goOnFromHere() {
    const kept = game.moves.slice(0, view), lost = game.moves.length - kept.length
    // Not from `at`: a hand could be making the next move then, and the detector would take it as already made.
    const from = (kept.at(-1)?.t ?? 0) / 1000
    const go = () => { changePaused(false); run(source, { ...game, moves: kept }, from) }
    if (!lost) return go()
    setQuestion({
      title: `Analyze again from ${clock(from)}?`, action: 'Analyze again', onYes: go,
      text: `The ${lost === 1 ? 'move' : `${lost} moves`} after this point will be deleted and looked for again.`,
    })
  }

  // ---- corrections

  // The analysis is well past the last move, so later ones may have been missed.
  const leftBehind = () => analyzed.current * video.current.duration - game.moves.at(-1).t / 1000 > 3

  // `ply`: moves before this one. While looking back it replaces all the later ones, which are looked for again.
  function play(san, ply = game.moves.length) {
    const redo = at !== null && ply === game.moves.length - 1 && status.state !== 'error' && !leftBehind()
    if (redo) { // the detector keeps what it has learnt of the board, which a new one could not
      detector.current.undo()
      setAt(null)
      detector.current.look(null)
      showTime(analyzed.current)
    } else if (at !== null) {
      const { from, to } = chessAt(game.moves, ply).move(san)
      const t = Math.min(at * 1000, game.moves[ply]?.t ?? Infinity) // the moment of the move it replaces
      return run(source, { ...game, moves: [...game.moves.slice(0, ply), { san, from, to, t }] }, t / 1000)
    }
    setView(null)
    if (detector.current) detector.current.play(san, ply)
    else {
      const { from, to } = chessAt(game.moves).move(san)
      setMoves([...game.moves, { san, from, to }])
    }
    changeNotice(null)
  }

  function undo() {
    // If the video went on after this move, stay at its moment: what came later has to be looked for again.
    if (source === 'file' && at === null && leftBehind()) {
      const { t } = game.moves.at(-1)
      setView(game.moves.length - 1)
      setAt(t / 1000)
      detector.current?.look(t / 1000)
      showTime(t / 1000 / video.current.duration)
    }
    if (detector.current) detector.current.undo()
    else setMoves(game.moves.slice(0, -1))
    changeNotice(null)
  }

  function openSaved() {
    goHome() // in case the camera is still opening
    setStatus({ state: 'saved', text: 'Saved game' })
    setScreen('game')
  }

  function deleteSaved() {
    setQuestion({ title: 'Delete the saved game?', text: 'It cannot be recovered.', action: 'Delete', onYes: () => setGame(newGame()) })
  }

  const turn = useMemo(() => turnText(chessAt(game.moves)), [game.moves])
  const over = ['finished', 'error'].includes(status.state)
  const asking = source === 'file' && notice?.type === 'ambiguous'
  const shown = at !== null ? { state: 'paused', text: 'Looking back' }
    : adding && source === 'file' ? { state: 'moving', text: 'Waiting for your move' }
    : over ? status
    : paused ? { state: 'paused', text: 'Paused' }
    : asking ? { state: 'moving', text: 'Waiting for your answer' }
    : { state: status.state, text: status.text || turn }

  return (
    <div className="app" data-screen={screen} data-source={source ?? 'none'} data-shape={size && size[0] > size[1] ? 'wide' : 'tall'}>
      <header>
        <h1>digichess</h1>
        {screen !== 'home' && <button id="go-home" onClick={() => goHome()}><Icon name="back" />Home</button>}
      </header>
      <main ref={main} tabIndex={-1}>
        {error && <p id="error" role="alert">{error}</p>}
        {screen === 'home' && (
          <Home game={game} opening={opening} onCamera={() => askToReplace(() => chooseCamera())} onResume={() => chooseCamera(undefined, 'saved')} onCancel={() => goHome()}
            onFile={file => askToReplace(() => chooseFile(file))} onOpen={openSaved} onDelete={deleteSaved} />
        )}
        <div id="work">
          {/* The video stays mounted on every screen: it is the source of the analysis. */}
          <div id="source">
            {screen === 'calibrate' && (
              <CalibrationHelp corners={corners} rough={rough} refining={refining} {...cameras} source={source} onCamera={id => chooseCamera(id, resume)} />
            )}
            <div id="stage" style={size && { '--ratio': size[0] / size[1] }}>
              <video id="video" ref={video} muted playsInline preload="auto" onResize={onVideoResize} />
              {size && screen !== 'home' && <Overlay size={size} corners={corners} editing={screen === 'calibrate'} onChange={changeCorners} onComplete={completeCorners} />}
            </div>
            {screen === 'calibrate' && (
              <CalibrationActions size={size} corners={corners} setCorners={changeCorners} refining={refining} rough={rough} setRough={setRough} onFit={() => completeCorners(corners)} onStart={askToStart} />
            )}
            {screen === 'game' && source && (
              <div id="controls">
                <p id="status" role="status" data-state={shown.state}>{shown.text}</p>
                {source === 'file' && (
                  <div id="timeline">
                    <input type="range" id="progress" ref={progress} min="0" max="1" step="0.002" defaultValue="0" aria-label="Position in the video"
                      title="Drag to go back in the video" onChange={e => onSeek(+e.target.value)} />
                    <span ref={time} />
                  </div>
                )}
                <div className="row">
                  {at !== null ? <button id="go-on" className="primary" title="Analyze again from here" onClick={goOnFromHere}><Icon name="play" /><span>Go on</span></button>
                    : <button id="pause" disabled={over} onClick={() => changePaused(!paused)}><Icon name={paused ? 'play' : 'pause'} /><span>{paused ? 'Resume' : 'Pause'}</span></button>}
                  {source === 'file' && (
                    <>
                      <select id="speed" aria-label="Speed" title="Speed" value={speed} onChange={e => changeSpeed(+e.target.value)}>
                        {speeds.slice(0, limit)}
                        {limit < MAX_SPEED && <optgroup label="Too fast for this browser" disabled>{speeds.slice(limit)}</optgroup>}
                      </select>
                      <button id="fastest" aria-pressed={speed === limit} title="Analyze the whole video as fast as possible"
                        onClick={() => changeSpeed(speed === limit ? 1 : limit)}><Icon name="fast" /><span>Fastest</span></button>
                    </>
                  )}
                  <button id="recalibrate" title="Recalibrate" onClick={recalibrate}><Icon name="corners" /><span>Recalibrate</span></button>
                </div>
              </div>
            )}
          </div>
          {screen === 'game' && (
            <Game game={game} turn={source ? null : turn} notice={notice} view={view} lookingBack={at !== null} onView={lookAt} onMove={ply => lookAt(ply, (game.moves[ply - 1].t ?? 0) / 1000)} onStep={n => setView(view + n)}
              onAdding={value => { wait.current.adding = value && source === 'file'; setAdding(value) }} onPlay={play} onUndo={undo}
              onDismiss={() => changeNotice(null)} onDetails={details => setGame(g => ({ ...g, ...details }))} />
          )}
        </div>
      </main>
      {question && (
        <Dialog title={question.title} onClose={() => setQuestion(null)}>
          <p>{question.text}</p>
          {question.moves && <Board moves={question.moves} ply={question.moves.length} />}
          <form method="dialog" className="row end">
            <button id="confirm-cancel">Cancel</button>
            <button id="confirm-ok" className="primary" onClick={question.onYes}>{question.action}</button>
          </form>
        </Dialog>
      )}
    </div>
  )
}

function CalibrationHelp({ corners, rough, refining, cameras, cameraId, source, onCamera }) {
  const n = corners.length
  const [title, text] = n < 4 ? ['Tap the four corners of the board', 'In any order, where the squares end. The wooden edge does not count.']
    : refining ? ['Fitting the grid…', 'One moment.']
    : rough ? ['Drag each ring to a corner', 'Take them to where the squares end. Then press Fit the grid.']
    : validCorners(corners) ? ['Does the grid match the squares?', 'White must be on ranks 1 and 2; if not, press Rotate. Drag a ring to move a corner.']
    : ['These corners do not form a board', 'Drag the rings to the corners, or clear them and tap again.']
  return (
    <div id="help">
      <div role="status">
        <h2>{title}</h2>
        <p id="corner-prompt">{text}</p>
      </div>
      {n < 4 && <p id="corner-count" aria-label={`${n} of 4 corners marked`}>{[0, 1, 2, 3].map(i => <i key={i} data-on={i < n || undefined} />)}</p>}
      {source === 'camera' && cameras.length > 1 && (
        <label id="camera-row">Camera{' '}
          <select id="camera-select" value={cameraId} onChange={e => onCamera(e.target.value)}>
            {cameras.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
      )}
    </div>
  )
}

function CalibrationActions({ size: [w, h], corners, setCorners, refining, rough, setRough, onFit, onStart }) {
  const placeAll = () => {
    const r = Math.min(w, h) * 0.35
    flushSync(() => {
      setCorners([[-r, -r], [r, -r], [r, r], [-r, r]].map(([x, y]) => [w / 2 + x, h / 2 + y]))
      setRough(true)
    })
    document.querySelector('.corner').focus()
  }
  return (
    <div id="calibration-actions" className="row">
      <button id="start" className="primary" disabled={refining || !validCorners(corners)} onClick={onStart}>Start</button>
      {rough && <button id="fit-corners" onClick={onFit}><Icon name="corners" />Fit the grid</button>}
      {corners.length === 4 && !rough && <button id="rotate-corners" disabled={refining} onClick={() => setCorners(turnCorners(corners, 1))}><Icon name="rotate" />Rotate</button>}
      {corners.length < 4 && <button id="place-corners" onClick={placeAll}>Place them for me</button>}
      {corners.length > 0 && <button id="clear-corners" onClick={() => setCorners([])}>Clear</button>}
    </div>
  )
}
