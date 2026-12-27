import { createDetector } from './detector.js'
import { boardSvg } from './board.js'
import { buildPgn, chessAt, spanish } from './game.js'
import { boardProjection, cornersFromUrl, validCorners } from './geometry.js'

const $ = id => document.getElementById(id)
const video = $('video')
const overlay = $('overlay')
const NAMES = ['a8', 'h8', 'h1', 'a1']
const STEP = 1 / 8 // segundos entre fotogramas analizados
const MAX_SIDE = 1280 // fotogramas mayores se reducen antes de analizarlos
const KEY = 'digichess'

const newGame = () => ({ moves: [], white: '', black: '', result: '*', date: new Date().toLocaleDateString('sv') })
let game = load() ?? newGame()
let detector = null
let source = null // 'camera' | 'file'
let run = 0 // cambia para detener el bucle de análisis en curso
let paused = false
let corners = []
let notice = null // evento ambiguous o illegal sin resolver
let viewPly = null // null: seguir la última jugada
let wakeLock = null

// ---- partida guardada

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY))
    chessAt(saved.moves) // lanza si está dañada
    return saved
  } catch { return null }
}

function save() {
  try {
    if (game.moves.length) localStorage.setItem(KEY, JSON.stringify(game))
    else localStorage.removeItem(KEY)
  } catch {
    showError('No se puede guardar la partida en este navegador. Descarga el PGN antes de cerrar.')
  }
}

// ---- pantallas

function show(screen) {
  document.body.dataset.screen = screen
  document.body.dataset.source = source ?? 'none'
  $('go-home').hidden = screen === 'home'
  $('saved').hidden = !game.moves.length
  $('saved-text').textContent = `Tienes una partida guardada con ${game.moves.length} ${game.moves.length === 1 ? 'jugada' : 'jugadas'}. ` +
    'Si usas la cámara, seguirá desde su última posición.'
  scrollTo(0, 0)
}

function showError(text) {
  $('error').textContent = text
  $('error').hidden = !text
}

function setStatus(state, text) {
  $('status').dataset.state = state
  $('status').textContent = text
}

function stopSource() {
  run++
  video.srcObject?.getTracks().forEach(t => t.stop())
  if (video.src) URL.revokeObjectURL(video.src)
  video.srcObject = null
  video.removeAttribute('src')
  video.load()
  wakeLock?.release()
  wakeLock = null
  source = null
  detector = null
  notice = null
}

// ---- cámara y archivo

const once = (target, ok) => new Promise((resolve, reject) => {
  const done = e => {
    target.removeEventListener(ok, done)
    target.removeEventListener('error', done)
    target.removeEventListener('abort', done)
    e.type === ok ? resolve() : reject(new Error(e.type))
  }
  for (const type of [ok, 'error', 'abort']) target.addEventListener(type, done)
})

async function openCamera(deviceId) {
  showError('')
  if (!navigator.mediaDevices) {
    return showError('El navegador solo da la cámara por HTTPS o en localhost. Arranca con «npm run movil» y abre la dirección https.')
  }
  stopSource()
  const mine = run
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }), width: { ideal: 1920 }, height: { ideal: 1080 } },
    })
    if (mine !== run) return stream.getTracks().forEach(t => t.stop())
    const [track] = stream.getVideoTracks()
    track.addEventListener('ended', () => {
      if (video.srcObject === stream) showError('La cámara se ha desconectado. Vuelve a Inicio y ábrela otra vez; la partida está guardada.')
    })
    source = 'camera'
    video.srcObject = stream
    const ready = once(video, 'loadeddata')
    await video.play()
    await ready
    const cameras = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput')
    $('camera-select').replaceChildren(...cameras.map((c, i) =>
      new Option(c.label || `Cámara ${i + 1}`, c.deviceId, false, c.deviceId === track.getSettings().deviceId)))
    $('camera-row').hidden = cameras.length < 2
    sourceReady()
  } catch (e) {
    if (mine !== run) return
    stopSource()
    show('home')
    showError(e.name === 'NotAllowedError' ? 'No hay permiso para usar la cámara. Actívalo en los ajustes del navegador y vuelve a intentarlo.'
      : e.name === 'NotFoundError' ? 'No se ha encontrado ninguna cámara.'
      : `No se puede abrir la cámara (${e.name}).`)
  }
}

async function openFile(file) {
  showError('')
  if (game.moves.length && !confirm('El vídeo empieza una partida nueva y borra la guardada. ¿Seguir?')) return
  stopSource()
  const mine = run
  try {
    const ready = once(video, 'loadeddata')
    source = 'file'
    video.src = URL.createObjectURL(file)
    video.play().then(() => video.pause(), () => {}) // Safari en iPhone no carga imagen sin play()
    await ready
    video.pause()
    if (!Number.isFinite(video.duration)) await seek(1e9) // grabaciones webm sin duración
    await seek(0)
    if (mine === run) sourceReady()
  } catch {
    if (mine !== run) return
    stopSource()
    show('home')
    showError('Este navegador no puede leer ese vídeo. Prueba con Chrome o Safari, o convierte el vídeo a MP4 (H.264).')
  }
}

function seek(t) {
  const seeked = once(video, 'seeked')
  video.currentTime = t
  return seeked
}

function sourceReady() {
  const fromUrl = cornersFromUrl(location.search)
  const sameSize = game.size?.[0] === video.videoWidth && game.size?.[1] === video.videoHeight
  corners = fromUrl ?? (source === 'camera' && sameSize ? game.corners : [])
  if (fromUrl) startAnalysis()
  else calibrate()
}

// ---- calibración

function calibrate() {
  run++
  show('calibrate')
  drawOverlay()
}

function drawOverlay(focus) {
  const w = video.videoWidth, h = video.videoHeight
  overlay.setAttribute('viewBox', `0 0 ${w} ${h}`)
  $('stage').style.setProperty('--ratio', w / h)
  const calibrating = document.body.dataset.screen === 'calibrate'
  const px = w / (overlay.getBoundingClientRect().width || w) // un px de pantalla, en px del vídeo
  const ok = validCorners(corners)
  let out = ''
  if (ok) {
    const at = boardProjection(corners)
    const line = (a, b) => `M${at(...a)}L${at(...b)}`
    let d = ''
    for (let i = 0; i <= 8; i += calibrating ? 1 : 8) d += line([i / 8, 0], [i / 8, 1]) + line([0, i / 8], [1, i / 8])
    out += `<path class="grid-shadow" d="${d}"/><path class="grid" d="${d}"/>`
    if (calibrating) {
      const label = (text, u, v) => {
        const [x, y] = at(u, v)
        out += `<text x="${x}" y="${y}" font-size="${14 * px}">${text}</text>`
      }
      for (let i = 0; i < 8; i++) {
        label('abcdefgh'[i], (i + 0.5) / 8, 7.5 / 8)
        if (i) label(i + 1, 0.5 / 8, (7.5 - i) / 8)
      }
    }
  }
  if (calibrating) {
    corners.forEach(([x, y], i) => {
      out += `<g class="corner" data-i="${i}" tabindex="0" role="button" aria-label="Esquina ${NAMES[i]}. Muévela con las flechas" transform="translate(${x} ${y}) scale(${px})">
        <circle class="hit" r="24"/><circle class="ring" r="13"/><circle class="center" r="2.5"/><text y="-20" font-size="14">${NAMES[i]}</text></g>`
    })
  }
  overlay.innerHTML = out
  if (focus != null) overlay.querySelector(`[data-i="${focus}"]`)?.focus()
  $('start').disabled = !ok
  $('place-corners').hidden = corners.length === 4
  $('clear-corners').disabled = !corners.length
  $('corner-prompt').textContent = corners.length < 4
    ? `Toca la esquina exterior de ${NAMES[corners.length]} (${corners.length + 1} de 4).`
    : ok ? 'Comprueba que la rejilla cae sobre las casillas y que las blancas están en las filas 1 y 2. Arrastra las esquinas para ajustarla.'
    : 'Las esquinas están cruzadas o al revés. El orden es a8, h8, h1, a1.'
}

function videoPoint(e) {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(overlay.getScreenCTM().inverse())
  return [p.x, p.y]
}

function setCorner(i, x, y, focus) {
  corners[i] = [Math.min(Math.max(x, 0), video.videoWidth), Math.min(Math.max(y, 0), video.videoHeight)]
  drawOverlay(focus)
}

let drag = null
overlay.addEventListener('pointerdown', e => {
  if (document.body.dataset.screen !== 'calibrate') return
  const handle = e.target.closest('.corner')
  if (!handle) return
  const i = +handle.dataset.i, [x, y] = videoPoint(e)
  drag = { i, dx: corners[i][0] - x, dy: corners[i][1] - y }
  overlay.setPointerCapture(e.pointerId)
  handle.focus()
  e.preventDefault()
})
overlay.addEventListener('pointermove', e => {
  if (!drag) return
  const [x, y] = videoPoint(e)
  setCorner(drag.i, x + drag.dx, y + drag.dy, drag.i)
})
for (const type of ['pointerup', 'pointercancel']) overlay.addEventListener(type, () => setTimeout(() => { drag = null }))
overlay.addEventListener('click', e => {
  if (drag || document.body.dataset.screen !== 'calibrate' || corners.length === 4 || e.target.closest('.corner')) return
  setCorner(corners.length, ...videoPoint(e))
})
overlay.addEventListener('keydown', e => {
  const i = e.target.closest('.corner')?.dataset.i
  const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
  if (i == null || !move) return
  e.preventDefault()
  const n = e.shiftKey ? 20 : 2
  setCorner(+i, corners[i][0] + move[0] * n, corners[i][1] + move[1] * n, i)
})
addEventListener('resize', () => { if (source && video.videoWidth) drawOverlay() })

// Al girar el móvil cambia el tamaño del vídeo y las esquinas dejan de valer.
video.addEventListener('resize', () => {
  if (source !== 'camera' || !detector || !video.videoWidth) return
  if (video.videoWidth === game.size[0] && video.videoHeight === game.size[1]) return
  corners = []
  calibrate()
  showError('La imagen ha girado. Vuelve a marcar las esquinas; la partida sigue guardada.')
})

// ---- análisis

function startAnalysis() {
  showError('')
  if (source === 'file') game = newGame()
  const w = video.videoWidth, h = video.videoHeight
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h))
  const canvas = new OffscreenCanvas(Math.round(w * scale), Math.round(h * scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  detector = createDetector({
    width: canvas.width,
    height: canvas.height,
    corners: corners.map(([x, y]) => [x * canvas.width / w, y * canvas.height / h]),
  })
  for (const { san } of game.moves) detector.play(san)
  game.size = [w, h]
  game.corners = corners
  notice = null
  viewPly = null
  paused = false
  $('pause').textContent = 'Pausa'
  const mine = ++run
  const analyze = tMs => {
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    handle(detector.push(ctx.getImageData(0, 0, canvas.width, canvas.height).data, tMs) ?? [])
  }
  show('game')
  setStatus('stable', 'Mirando el tablero…')
  fillForm()
  render()
  drawOverlay()
  ;(source === 'file' ? analyzeFile : analyzeCamera)(analyze, () => mine === run).catch(e => {
    if (mine !== run) return
    console.error(e)
    setStatus('error', 'Análisis detenido')
    showError('El análisis se ha detenido por un error. Las jugadas están guardadas; pulsa Recalibrar para volver a empezar.')
  })
}

const sleep = ms => new Promise(r => setTimeout(r, ms))

async function analyzeCamera(analyze, active) {
  keepAwake()
  const t0 = performance.now()
  while (active()) {
    const start = performance.now()
    if (!paused && !document.hidden && video.readyState >= 2) analyze(start - t0)
    await sleep(Math.max(10, STEP * 1000 - (performance.now() - start)))
  }
}

// Avanza por el tiempo del vídeo, no por el reloj: si el equipo es lento tarda más, pero no se salta nada.
async function analyzeFile(analyze, active) {
  keepAwake()
  const end = video.duration
  for (let i = 0; ; i++) {
    const t = Math.min(i * STEP, end)
    while (active() && (paused || notice?.type === 'ambiguous')) await sleep(50)
    if (!active()) return
    await seek(t)
    if (!active()) return
    analyze(t * 1000)
    $('progress').value = t / end
    if (t === end) break
  }
  wakeLock?.release()
  wakeLock = null
  setStatus('finished', 'Vídeo terminado')
}

async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen') } catch { /* batería baja o no disponible */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !detector || $('status').dataset.state === 'finished') return
  keepAwake()
  if (source === 'camera') video.play().catch(() => {})
})

function handle(events) {
  for (const e of events) {
    if (e.type === 'state') {
      if (e.state === 'moving') setStatus('moving', 'Mano encima del tablero')
      else setStatus('stable', 'Listo')
    } else if (e.type === 'move') {
      notice = null
      sync()
    } else if (JSON.stringify([e.type, e.options, e.squares]) !== JSON.stringify([notice?.type, notice?.options, notice?.squares])) {
      notice = e
      render()
    }
  }
}

// ---- partida

function sync() {
  if (detector) game.moves = detector.history()
  save()
  render()
}

function play(san) {
  if (detector) detector.play(san)
  else {
    const { from, to } = chessAt(game.moves).move(san)
    game.moves.push({ san, from, to })
  }
  notice = null
  viewPly = null
  sync()
}

function undo() {
  if (detector) detector.undo()
  else game.moves.pop()
  notice = null
  viewPly = null
  sync()
}

function goTo(ply) {
  viewPly = ply >= game.moves.length ? null : Math.max(0, ply)
  render()
}

function button(text, onClick, props = {}) {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: text, ...props })
  b.addEventListener('click', onClick)
  return b
}

function render() {
  const { moves } = game
  const ply = viewPly ?? moves.length
  const live = ply === moves.length
  $('board').innerHTML = boardSvg(chessAt(moves, ply), moves[ply - 1], live && notice?.type === 'illegal' ? notice.squares : [])

  $('moves').replaceChildren(...moves.reduce((rows, m, i) => {
    if (i % 2 === 0) rows.push(document.createElement('li'))
    const b = button(spanish(m.san), () => goTo(i + 1))
    b.dataset.san = m.san
    if (ply === i + 1) b.setAttribute('aria-current', 'true')
    rows.at(-1).append(b)
    return rows
  }, []))
  const current = $('moves').querySelector('[aria-current]')
  if (current) $('moves').scrollTop = current.offsetTop - $('moves').clientHeight / 2
  $('no-moves').hidden = moves.length > 0

  $('first').disabled = $('prev').disabled = ply === 0
  $('last').disabled = $('next').disabled = live
  $('undo').disabled = $('download').disabled = !moves.length

  const squares = notice?.squares ?? []
  const legal = chessAt(moves).moves({ verbose: true })
  const fits = legal.filter(m => squares.includes(m.from) || squares.includes(m.to))
  const group = (label, list) => {
    const g = Object.assign(document.createElement('optgroup'), { label })
    g.append(...list.map(m => new Option(`${spanish(m.san)} (${m.from}-${m.to})`, m.san)))
    return g
  }
  $('manual-move').replaceChildren(new Option(legal.length ? 'Jugada a mano…' : 'Partida terminada', ''),
    ...(fits.length ? [group('Tocan las casillas del aviso', fits)] : []),
    ...(legal.length ? [group('Jugadas legales', legal.filter(m => !fits.includes(m)))] : []))
  $('manual-move').disabled = $('add-move').disabled = !legal.length

  renderNotice(fits)
}

function renderNotice(fits) {
  const box = $('notice')
  box.hidden = !notice
  box.dataset.type = notice?.type ?? ''
  if (!notice) return box.replaceChildren()
  const text = document.createElement('p')
  const row = Object.assign(document.createElement('div'), { className: 'row' })
  const options = notice.type === 'ambiguous' ? notice.options : fits.slice(0, 6).map(m => m.san)
  text.textContent = notice.type === 'ambiguous' ? '¿Qué jugada se ha hecho?'
    : `Ninguna jugada legal explica el cambio en ${notice.squares.join(', ')}. Corrige el tablero` +
      (options.length ? ', elige una de estas jugadas o busca otra en Corregir.' : ' o elige la jugada en Corregir.')
  row.append(...options.map(san => {
    const b = button(spanish(san), () => play(san))
    b.dataset.san = san
    return b
  }), button('Descartar', () => { notice = null; render() }, { className: 'quiet' }))
  box.replaceChildren(text, row)
}

function fillForm() {
  for (const id of ['white', 'black', 'result']) $(id).value = game[id]
}

function download() {
  const url = URL.createObjectURL(new Blob([buildPgn(game)], { type: 'application/x-chess-pgn' }))
  Object.assign(document.createElement('a'), { href: url, download: `digichess-${game.date}.pgn` }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

// ---- botones

$('use-camera').onclick = () => openCamera()
$('camera-select').onchange = e => openCamera(e.target.value)
$('video-file').onchange = e => {
  const [file] = e.target.files
  if (file) openFile(file)
  e.target.value = ''
}
$('open-saved').onclick = () => {
  viewPly = null
  setStatus('saved', 'Partida guardada')
  show('game')
  fillForm()
  render()
}
$('delete-saved').onclick = () => {
  if (!confirm('¿Borrar la partida guardada? No se puede recuperar.')) return
  game = newGame()
  save()
  show('home')
}
$('go-home').onclick = () => { stopSource(); showError(''); show('home') }
$('start').onclick = startAnalysis
$('place-corners').onclick = () => {
  const w = video.videoWidth, h = video.videoHeight, r = Math.min(w, h) * 0.35
  corners = [[-r, -r], [r, -r], [r, r], [-r, r]].map(([x, y]) => [w / 2 + x, h / 2 + y])
  drawOverlay(0)
}
$('clear-corners').onclick = () => { corners = []; drawOverlay() }
$('pause').onclick = () => {
  paused = !paused
  $('pause').textContent = paused ? 'Seguir' : 'Pausa'
}
$('recalibrate').onclick = () => {
  if (source === 'file' && game.moves.length && !confirm('El vídeo se analizará otra vez desde el principio y se borrarán las jugadas. ¿Seguir?')) return
  calibrate()
}
$('first').onclick = () => goTo(0)
$('prev').onclick = () => goTo((viewPly ?? game.moves.length) - 1)
$('next').onclick = () => goTo((viewPly ?? game.moves.length) + 1)
$('last').onclick = () => goTo(game.moves.length)
$('undo').onclick = undo
$('add-move').onclick = () => { if ($('manual-move').value) play($('manual-move').value) }
$('pgn-form').onsubmit = e => { e.preventDefault(); download() }
$('pgn-form').oninput = () => {
  for (const id of ['white', 'black', 'result']) game[id] = $(id).value
  save()
}

show('home')
