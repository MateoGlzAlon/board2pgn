// Cámara, vídeo y bucle de análisis. Sin React: la interfaz solo recibe los eventos.
import { createDetector } from './detector.js'

const STEP = 1 / 8 // segundos entre fotogramas analizados
const MAX_SIDE = 1280 // fotogramas mayores se reducen antes de analizarlos

const sleep = ms => new Promise(r => setTimeout(r, ms))

const once = (target, ok) => new Promise((resolve, reject) => {
  const done = e => {
    for (const type of [ok, 'error', 'abort']) target.removeEventListener(type, done)
    e.type === ok ? resolve() : reject(new Error(e.type))
  }
  for (const type of [ok, 'error', 'abort']) target.addEventListener(type, done)
})

function seek(video, t) {
  const seeked = once(video, 'seeked')
  video.currentTime = t
  return seeked
}

// Instante del siguiente fotograma mostrado, o null si no llega ninguno.
const nextFrame = video => new Promise(resolve => {
  const id = video.requestVideoFrameCallback?.((_, { mediaTime }) => { clearTimeout(timer); resolve(mediaTime) })
  const timer = setTimeout(() => { video.cancelVideoFrameCallback?.(id); resolve(null) }, 500)
})

export function closeSource(video) {
  video.srcObject?.getTracks().forEach(t => t.stop())
  if (video.src) URL.revokeObjectURL(video.src)
  video.srcObject = null
  video.removeAttribute('src')
  video.load()
}

export async function openCamera(video, deviceId, signal, onEnded) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }), width: { ideal: 1920 }, height: { ideal: 1080 } },
  })
  if (signal.aborted) {
    stream.getTracks().forEach(t => t.stop())
    return
  }
  const [track] = stream.getVideoTracks()
  track.addEventListener('ended', () => { if (video.srcObject === stream) onEnded() })
  video.srcObject = stream
  const ready = once(video, 'loadeddata')
  await video.play()
  await ready
  const cameras = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput')
  return {
    cameraId: track.getSettings().deviceId,
    cameras: cameras.map((c, i) => ({ id: c.deviceId, label: c.label || `Cámara ${i + 1}` })),
  }
}

export async function openFile(video, file) {
  const ready = once(video, 'loadeddata')
  video.src = URL.createObjectURL(file)
  video.play().then(() => video.pause(), () => {}) // Safari en iPhone no carga imagen sin play()
  await ready
  video.pause()
  if (!Number.isFinite(video.duration)) await seek(video, 1e9) // grabaciones webm sin duración
  await seek(video, 0)
}

// Devuelve el detector y `done`, que termina al acabar el vídeo o al abortar `signal`.
export function analyze({ video, corners, moves, signal, isWaiting, onEvents, onProgress }) {
  const w = video.videoWidth, h = video.videoHeight
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const detector = createDetector({
    width: canvas.width,
    height: canvas.height,
    corners: corners.map(([x, y]) => [x * canvas.width / w, y * canvas.height / h]),
  })
  for (const { san } of moves) detector.play(san)

  const push = tMs => {
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const events = detector.push(ctx.getImageData(0, 0, canvas.width, canvas.height).data, tMs)
    if (events?.length) onEvents(events)
  }

  async function camera() {
    const t0 = performance.now()
    while (!signal.aborted) {
      const start = performance.now()
      if (!isWaiting() && !document.hidden && video.readyState >= 2) push(start - t0)
      await sleep(Math.max(10, STEP * 1000 - (performance.now() - start)))
    }
  }

  // Va por el tiempo del vídeo: lo reproduce y, si se pierde algún tramo, vuelve atrás y lo rellena.
  // Saltar siempre sería más simple, pero en vídeos con pocos fotogramas clave cada salto cuesta ~200 ms.
  async function file() {
    const end = video.duration
    let last = 0
    const jump = async t => {
      video.pause()
      await seek(video, t)
      if (signal.aborted) return
      push(t * 1000)
      last = t
      onProgress(t / end)
    }
    await jump(0)
    while (!signal.aborted && last < end) {
      if (isWaiting() || document.hidden) {
        video.pause()
        await sleep(50)
        continue
      }
      if (!video.ended) video.play().catch(() => {}) // si no puede reproducir, avanza a saltos
      const t = video.ended ? end : await nextFrame(video)
      if (signal.aborted) return
      if (t === null) {
        if (!video.ended && !document.hidden) await jump(Math.min(last + STEP, end))
      } else if (t === end || t - last > STEP * 1.5) {
        while (!signal.aborted && !isWaiting() && last < t) await jump(Math.min(last + STEP, t))
      } else if (t - last > STEP * 0.8) {
        push(t * 1000)
        last = t
        onProgress(t / end)
      }
    }
    video.pause()
  }

  const awake = keepAwake(video, signal)
  return { detector, done: (video.srcObject ? camera() : file()).finally(awake) }
}

// Pantalla encendida durante el análisis; el navegador la suelta al cambiar de app y hay que volver a pedirla.
function keepAwake(video, signal) {
  let lock = null, over = false
  const ask = async () => {
    if (document.hidden) return
    if (video.srcObject) video.play().catch(() => {})
    try {
      lock = await navigator.wakeLock?.request('screen')
      if (over) lock?.release()
    } catch { /* batería baja o no disponible */ }
  }
  const release = () => {
    over = true
    document.removeEventListener('visibilitychange', ask)
    lock?.release()
  }
  document.addEventListener('visibilitychange', ask)
  signal.addEventListener('abort', release)
  ask()
  return release
}
