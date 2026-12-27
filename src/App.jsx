import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { analyze, closeSource, openCamera, openFile } from './capture.js'
import Game from './Game.jsx'
import { chessAt, loadGame, newGame, saveGame } from './game.js'
import { cornersFromUrl, validCorners } from './geometry.js'
import Overlay, { CORNER_NAMES } from './Overlay.jsx'

const same = (a, b) => JSON.stringify([a?.type, a?.options, a?.squares]) === JSON.stringify([b?.type, b?.options, b?.squares])

export default function App() {
  const [screen, setScreen] = useState('home') // home | calibrate | game
  const [source, setSource] = useState(null) // camera | file
  const [size, setSize] = useState(null)
  const [corners, setCorners] = useState([])
  const [game, setGame] = useState(loadGame)
  const [status, setStatus] = useState({ state: 'saved', text: '' })
  const [notice, setNotice] = useState(null) // evento ambiguous o illegal sin resolver
  const [paused, setPaused] = useState(false)
  const [error, setError] = useState('')
  const [cameras, setCameras] = useState({ cameras: [], cameraId: '' })

  const video = useRef(null)
  const progress = useRef(null)
  const detector = useRef(null)
  const task = useRef(null) // AbortController de la apertura o el análisis en curso
  const wait = useRef({ paused: false, notice: null }) // lo que mira el bucle sin pasar por el render

  useEffect(() => {
    const el = video.current
    return () => { task.current?.abort(); closeSource(el) }
  }, [])

  useEffect(() => {
    try { saveGame(game) } catch {
      setError('No se puede guardar la partida en este navegador. Descarga el PGN antes de cerrar.')
    }
  }, [game])

  useEffect(() => { scrollTo(0, 0) }, [screen])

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
    closeSource(video.current)
    detector.current = null
    changeNotice(null)
    setSource(null)
    setError(message)
    setScreen('home')
  }

  // ---- abrir cámara o archivo

  function sourceReady(kind) {
    const next = [video.current.videoWidth, video.current.videoHeight]
    const fromUrl = cornersFromUrl(location.search)
    const reuse = kind === 'camera' && String(game.size) === String(next)
    const initial = fromUrl ?? (reuse ? game.corners : [])
    setSource(kind)
    setSize(next)
    setCorners(initial)
    if (fromUrl) start(kind, initial)
    else setScreen('calibrate')
  }

  async function chooseCamera(deviceId) {
    if (!navigator.mediaDevices) {
      return setError('El navegador solo da la cámara por HTTPS o en localhost. Arranca con «npm run movil» y abre la dirección https.')
    }
    setError('')
    const signal = newTask()
    closeSource(video.current)
    try {
      const found = await openCamera(video.current, deviceId, signal, () =>
        setError('La cámara se ha desconectado. Vuelve a Inicio y ábrela otra vez; la partida está guardada.'))
      if (signal.aborted) return
      setCameras(found)
      sourceReady('camera')
    } catch (e) {
      if (signal.aborted) return
      goHome(e.name === 'NotAllowedError' ? 'No hay permiso para usar la cámara. Actívalo en los ajustes del navegador y vuelve a intentarlo.'
        : e.name === 'NotFoundError' ? 'No se ha encontrado ninguna cámara.'
        : `No se puede abrir la cámara (${e.name}).`)
    }
  }

  async function chooseFile(file) {
    if (game.moves.length && !confirm('El vídeo empieza una partida nueva y borra la guardada. ¿Seguir?')) return
    setError('')
    const signal = newTask()
    closeSource(video.current)
    try {
      await openFile(video.current, file)
      if (!signal.aborted) sourceReady('file')
    } catch {
      if (!signal.aborted) goHome('Este navegador no puede leer ese vídeo. Prueba con Chrome o Safari, o convierte el vídeo a MP4 (H.264).')
    }
  }

  // ---- análisis

  function start(kind, points) {
    const signal = newTask()
    const { videoWidth, videoHeight } = video.current
    const base = kind === 'file' ? newGame() : game
    setGame({ ...base, corners: points, size: [videoWidth, videoHeight] })
    setError('')
    changeNotice(null)
    changePaused(false)
    setStatus({ state: 'stable', text: 'Mirando el tablero…' })
    setScreen('game')
    const fail = e => {
      if (signal.aborted) return
      console.error(e)
      setStatus({ state: 'error', text: 'Análisis detenido' })
      setError('El análisis se ha detenido por un error. Las jugadas están guardadas; pulsa Recalibrar para volver a empezar.')
    }
    try {
      const run = analyze({
        video: video.current,
        corners: points,
        moves: base.moves,
        signal,
        isWaiting: () => wait.current.paused || (kind === 'file' && wait.current.notice?.type === 'ambiguous'),
        onEvents,
        onProgress: value => { if (progress.current) progress.current.value = value },
      })
      detector.current = run.detector
      run.done.then(() => { if (!signal.aborted) setStatus({ state: 'finished', text: 'Vídeo terminado' }) }, fail)
    } catch (e) { fail(e) }
  }

  function onEvents(events) {
    for (const e of events) {
      if (e.type === 'state') {
        setStatus(e.state === 'moving' ? { state: 'moving', text: 'Mano encima del tablero' } : { state: 'stable', text: 'Listo' })
      } else if (e.type === 'move') {
        changeNotice(null)
        setMoves(detector.current.history())
      } else changeNotice(e)
    }
  }

  function calibrate() {
    task.current?.abort()
    detector.current = null
    changeNotice(null)
    setScreen('calibrate')
  }

  function recalibrate() {
    if (source === 'file' && game.moves.length && !confirm('El vídeo se analizará otra vez desde el principio y se borrarán las jugadas. ¿Seguir?')) return
    calibrate()
  }

  // Al girar el móvil cambia el tamaño del vídeo y las esquinas dejan de valer.
  function onVideoResize() {
    const { videoWidth, videoHeight } = video.current
    if (source !== 'camera' || !videoWidth || (videoWidth === size[0] && videoHeight === size[1])) return
    setSize([videoWidth, videoHeight])
    setCorners([])
    calibrate()
    setError('La imagen ha girado. Vuelve a marcar las esquinas; la partida sigue guardada.')
  }

  // ---- correcciones

  function play(san) {
    if (detector.current) {
      detector.current.play(san)
      setMoves(detector.current.history())
    } else {
      const { from, to } = chessAt(game.moves).move(san)
      setMoves([...game.moves, { san, from, to }])
    }
    changeNotice(null)
  }

  function undo() {
    if (detector.current) {
      detector.current.undo()
      setMoves(detector.current.history())
    } else setMoves(game.moves.slice(0, -1))
    changeNotice(null)
  }

  function openSaved() {
    setStatus({ state: 'saved', text: 'Partida guardada' })
    setScreen('game')
  }

  function deleteSaved() {
    if (confirm('¿Borrar la partida guardada? No se puede recuperar.')) setGame(newGame())
  }

  return (
    <div className="app" data-screen={screen} data-source={source ?? 'none'}>
      <header>
        <h1>digichess</h1>
        {screen !== 'home' && <button id="go-home" className="quiet" onClick={() => goHome()}>Inicio</button>}
      </header>
      <main>
        {error && <p id="error" role="alert">{error}</p>}
        {screen === 'home' && (
          <Home moves={game.moves.length} onCamera={() => chooseCamera()} onFile={chooseFile} onOpen={openSaved} onDelete={deleteSaved} />
        )}
        <div id="work">
          {/* El vídeo sigue montado en todas las pantallas: es la fuente del análisis. */}
          <div id="source">
            {screen === 'calibrate' && <CalibrationHelp corners={corners} {...cameras} source={source} onCamera={chooseCamera} />}
            <div id="stage" style={size && { '--ratio': size[0] / size[1] }}>
              <video id="video" ref={video} muted playsInline preload="auto" onResize={onVideoResize} />
              {size && screen !== 'home' && <Overlay size={size} corners={corners} editing={screen === 'calibrate'} onChange={setCorners} />}
            </div>
            {screen === 'calibrate' && <CalibrationActions size={size} corners={corners} setCorners={setCorners} onStart={() => start(source, corners)} />}
            {screen === 'game' && source && (
              <>
                {source === 'file' && <progress id="progress" ref={progress} max="1" aria-label="Vídeo analizado" />}
                <div className="row">
                  <button id="pause" disabled={['finished', 'error'].includes(status.state)} onClick={() => changePaused(!paused)}>{paused ? 'Seguir' : 'Pausa'}</button>
                  <button id="recalibrate" onClick={recalibrate}>Recalibrar</button>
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
      <h2>Graba el tablero y guarda la partida</h2>
      <p>Apoya la cámara donde se vean las 64 casillas y no la muevas. Empieza con las piezas en la posición inicial.</p>
      {moves > 0 && (
        <div id="saved" className="card">
          <p>Tienes una partida guardada con {moves} {moves === 1 ? 'jugada' : 'jugadas'}. Si usas la cámara, seguirá desde su última posición.</p>
          <div className="row">
            <button id="open-saved" onClick={onOpen}>Ver partida</button>
            <button id="delete-saved" className="danger" onClick={onDelete}>Borrar y empezar otra</button>
          </div>
        </div>
      )}
      <div className="row">
        <button id="use-camera" className="primary" onClick={onCamera}>Usar la cámara</button>
        <span className="file">
          <input type="file" id="video-file" accept="video/*" onChange={e => {
            const [file] = e.target.files
            if (file) onFile(file)
            e.target.value = ''
          }} />
          <label htmlFor="video-file">Abrir un vídeo</label>
        </span>
      </div>
      <p className="hint">El vídeo se analiza en este dispositivo y no se envía a ningún sitio.</p>
    </section>
  )
}

function CalibrationHelp({ corners, cameras, cameraId, source, onCamera }) {
  const n = corners.length
  return (
    <>
      <h2>Marca las esquinas del tablero</h2>
      <p id="corner-prompt" role="status">
        {n < 4 ? `Toca la esquina exterior de ${CORNER_NAMES[n]} (${n + 1} de 4).`
          : validCorners(corners) ? 'Comprueba que la rejilla cae sobre las casillas y que las blancas están en las filas 1 y 2. Arrastra las esquinas para ajustarla.'
          : 'Las esquinas están cruzadas o al revés. El orden es a8, h8, h1, a1.'}
      </p>
      {source === 'camera' && cameras.length > 1 && (
        <label id="camera-row">Cámara{' '}
          <select id="camera-select" value={cameraId} onChange={e => onCamera(e.target.value)}>
            {cameras.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        </label>
      )}
    </>
  )
}

function CalibrationActions({ size: [w, h], corners, setCorners, onStart }) {
  const placeAll = () => {
    const r = Math.min(w, h) * 0.35
    flushSync(() => setCorners([[-r, -r], [r, -r], [r, r], [-r, r]].map(([x, y]) => [w / 2 + x, h / 2 + y])))
    document.querySelector('.corner').focus()
  }
  return (
    <div className="row">
      <button id="start" className="primary" disabled={!validCorners(corners)} onClick={onStart}>Empezar</button>
      {corners.length < 4 && <button id="place-corners" onClick={placeAll}>Colocar las cuatro</button>}
      <button id="clear-corners" disabled={!corners.length} onClick={() => setCorners([])}>Borrar esquinas</button>
    </div>
  )
}
