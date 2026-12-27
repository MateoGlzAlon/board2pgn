#!/usr/bin/env node
// Pasa cada vídeo por el detector y compara el resultado con su PGN. Nunca llama a play() ni undo().
import { execFileSync, fork, spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { Chess } from 'chess.js'

const RAIZ = path.resolve(import.meta.dirname, '..')
const OFICIALES = {
  real2: ['vertical', false],
  synth_vert1: ['vertical', true],
  synth_diag1: ['diagonal', true],
  synth_diag2: ['diagonal', true],
  synth_diag3: ['diagonal', true],
}
const RESERVADA = 'synth_diag3'
const APARTE = ['cam_example', 'knightvision_3s']
const ANCHO = 640
const MAX_PROCESOS = 4
const LIMITE_MS = 15 * 60 * 1000

const AYUDA = `Uso: node tools/evaluar.js [opciones]
  --detector <ruta>   detector a probar (por defecto src/detector.js)
  --partidas <a,b>    solo esas (por defecto las 5 oficiales y las 2 pruebas aparte);
                      cualquier otra con .json y .pgn, como synth_dura1, sale en la tabla aparte
  --fixtures <dir>    otra carpeta de fixtures; se mira antes que test/fixtures
  --samples <dir>     carpeta de vídeos (por defecto samples/ del repositorio principal)
  --fps <n>           fotogramas por segundo que recibe el detector (por defecto 8)
  --reservada         ejecuta también ${RESERVADA}
  --salida <archivo>  dónde guardar la tabla, con todos los detalles
Sin --salida, solo una ejecución completa con src/detector.js actualiza docs/resultados.md,
y ahí los detalles de ${RESERVADA} no aparecen.`

// samples/ no está en git: solo existe en el repositorio principal, no en los worktrees.
export function carpetaSamples() {
  return path.join(execFileSync('git', ['-C', RAIZ, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim(), '../samples')
}

export function jugadasDePgn(pgn) {
  const c = new Chess()
  if (pgn.trim()) c.loadPgn(pgn)
  return c.history({ verbose: true }).map(m => ({ san: m.san, uci: m.from + m.to }))
}

export function jugadasDeTxt(txt) {
  return txt.split('\n').filter(l => l.trim() && !l.startsWith('#')).map(l => l.trim().split(/\s+/)[1])
}

export function comparar(esperadas, obtenidas) {
  let n = 0
  while (n < esperadas.length && n < obtenidas.length && esperadas[n] === obtenidas[n]) n++
  const exacto = n === esperadas.length && n === obtenidas.length
  const turno = `${Math.floor(n / 2) + 1}${n % 2 ? '...' : '.'}`
  return {
    correctas: n,
    total: esperadas.length,
    exacto,
    diferencia: exacto ? '-' : `${turno} esperada ${esperadas[n] ?? '(fin)'}, detectada ${obtenidas[n] ?? '(nada)'}`,
  }
}

// Partida ilegal: tiene que avisar, y todo lo que registre debe haber pasado en el tablero.
export function juzgarIlegal(fisicas, obtenidas, ilegales) {
  const quedan = [...fisicas]
  const inventadas = obtenidas.filter(m => {
    const i = quedan.indexOf(m)
    if (i >= 0) quedan.splice(i, 1)
    return i < 0
  })
  return { inventadas, ok: ilegales > 0 && inventadas.length === 0 }
}

function buscar(nombre, dirs) {
  for (const d of dirs) if (existsSync(path.join(d, nombre))) return path.join(d, nombre)
}

async function evaluar({ nombre, detector, dirs, samples, fps }) {
  const respuesta = nombre + (APARTE.includes(nombre) ? '.txt' : '.pgn')
  const rutas = [nombre + '.json', respuesta].map(f => buscar(f, dirs))
  const falta = [nombre + '.json', respuesta].filter((_, i) => !rutas[i])
  if (falta.length) return { estado: 'FALTA', detalle: falta.join(', ') }
  const fx = JSON.parse(readFileSync(rutas[0], 'utf8'))
  const video = path.resolve(samples, fx.video.replace(/^samples\//, ''))
  if (!existsSync(video)) return { estado: 'FALTA', detalle: `vídeo ${fx.video}` }

  const alto = Math.round((fx.height * ANCHO) / fx.width)
  const corners = fx.corners.map(([x, y]) => [(x * ANCHO) / fx.width, (y * alto) / fx.height])
  const { createDetector } = await import(pathToFileURL(detector))
  const d = createDetector({ width: ANCHO, height: alto, corners })

  const ff = spawn('ffmpeg', ['-v', 'error', '-i', video, '-an', '-vf', `fps=${fps},scale=${ANCHO}:${alto}`,
    '-pix_fmt', 'rgba', '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'pipe'] })
  let errores = ''
  ff.stderr.on('data', b => { errores += b })
  const fin = new Promise((ok, mal) => { ff.on('error', mal); ff.on('close', ok) })
  fin.catch(() => {}) // se vuelve a esperar abajo; evita un rechazo sin capturar mientras se lee

  const bytes = ANCHO * alto * 4
  let cuadro = new Uint8ClampedArray(bytes)
  let lleno = 0
  let cuadros = 0
  let dudas = 0
  let ilegales = 0
  for await (const trozo of ff.stdout) {
    for (let i = 0; i < trozo.length;) {
      const n = Math.min(bytes - lleno, trozo.length - i)
      cuadro.set(trozo.subarray(i, i + n), lleno)
      lleno += n
      i += n
      if (lleno < bytes) continue
      for (const e of d.push(cuadro, (cuadros * 1000) / fps) ?? []) {
        if (e.type === 'ambiguous') dudas++
        if (e.type === 'illegal') ilegales++
      }
      cuadros++
      cuadro = new Uint8ClampedArray(bytes) // copia nueva: el detector puede guardar la anterior
      lleno = 0
    }
  }
  const codigo = await fin
  if (codigo !== 0) throw new Error(`ffmpeg salió con ${codigo}: ${errores.trim()}`)
  if (!cuadros || lleno) throw new Error(`vídeo incompleto: ${cuadros} fotogramas y ${lleno} bytes sueltos`)

  const obtenidas = jugadasDePgn(d.pgn())
  const texto = readFileSync(rutas[1], 'utf8')
  const base = { vista: fx.view, sintetica: fx.synthetic, dudas, ilegales }
  if (nombre === 'cam_example') {
    const { ok, inventadas } = juzgarIlegal(jugadasDeTxt(texto), obtenidas.map(m => m.uci), ilegales)
    return { ...base, estado: ok ? 'OK' : 'FALLO', detalle: `${obtenidas.length} jugadas registradas, inventadas: ${inventadas.join(' ') || 'ninguna'}` }
  }
  if (nombre === 'knightvision_3s') {
    const r = comparar(jugadasDeTxt(texto), obtenidas.map(m => m.uci))
    const ok = r.correctas > 0 && r.correctas === obtenidas.length
    return { ...base, estado: ok ? 'OK' : 'FALLO', detalle: `${r.correctas}/${r.total} medias jugadas; diferencia: ${r.diferencia}` }
  }
  const r = comparar(jugadasDePgn(texto).map(m => m.san), obtenidas.map(m => m.san))
  return { ...base, ...r, detalle: `${r.correctas}/${r.total} medias jugadas; diferencia: ${r.diferencia}`, estado: r.exacto ? 'EXACTO' : 'FALLO' }
}

function enProceso(tarea) {
  return new Promise(ok => {
    const hijo = fork(fileURLToPath(import.meta.url), ['--hijo'], { timeout: LIMITE_MS, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] })
    let r
    hijo.on('message', m => { r = m })
    hijo.on('error', e => ok({ estado: 'ERROR', detalle: e.message }))
    hijo.on('close', (c, s) => ok(r ?? { estado: 'ERROR', detalle: `el proceso terminó sin resultado (${s ?? c})` }))
    hijo.send(tarea)
  })
}

const celda = s => String(s ?? '-').replace(/\s*\n\s*/g, ' ').replaceAll('|', '\\|')
const tabla = (cab, filas) => [cab, cab.map(() => '---'), ...filas].map(f => `| ${f.map(celda).join(' | ')} |`).join('\n')

function informe(res, { ocultar }) {
  const partidas = Object.keys(OFICIALES).filter(n => res[n]).map(n => {
    const [vista, sint] = OFICIALES[n]
    const r = ocultar && n === RESERVADA && res[n].estado !== 'RESERVADA'
      ? { estado: 'RESERVADA', detalle: 'ejecutada, resultado no publicado' } : res[n]
    return [n, r.vista ?? vista, (r.sintetica ?? sint) ? 'sintética' : 'real',
      r.total === undefined ? '-' : `${r.correctas}/${r.total}`, r.diferencia ?? r.detalle, r.dudas, r.ilegales, r.estado]
  })
  const aparte = Object.keys(res).filter(n => !(n in OFICIALES)).map(n => [n, res[n].vista, res[n].detalle, res[n].dudas, res[n].ilegales, res[n].estado])
  const trozos = []
  if (partidas.length) {
    trozos.push(tabla(['Partida', 'Vista', 'Tipo', 'Correctas', 'Primera diferencia', 'Dudas', 'Ilegales', 'Resultado'], partidas))
    trozos.push(`EXACTO sin ayuda: ${partidas.filter(f => f.at(-1) === 'EXACTO').length} de ${partidas.length}. "Correctas" cuenta las medias jugadas seguidas bien desde el principio.`)
  }
  if (aparte.length) {
    trozos.push('Pruebas aparte (no cuentan como partidas):')
    trozos.push(tabla(['Vídeo', 'Vista', 'Detalle', 'Dudas', 'Ilegales', 'Resultado'], aparte))
    if (APARTE.some(n => res[n])) trozos.push('cam_example no es legal: OK si avisa al menos una vez y no inventa jugadas. knightvision_3s dura 3,5 s: OK si registra al menos 1 de 2 medias jugadas y ninguna equivocada.')
  }
  return trozos.join('\n\n') + '\n'
}

async function main() {
  const { values: o } = parseArgs({ options: {
    detector: { type: 'string' }, partidas: { type: 'string' }, fixtures: { type: 'string' }, samples: { type: 'string' },
    fps: { type: 'string', default: '8' }, reservada: { type: 'boolean' }, salida: { type: 'string' }, help: { type: 'boolean' },
  } })
  if (o.help) return console.log(AYUDA)
  const todas = [...Object.keys(OFICIALES), ...APARTE]
  const elegidas = o.partidas?.split(',') ?? todas
  const fps = Number(o.fps)
  if (!(fps > 0)) throw new Error('--fps debe ser un número mayor que 0')
  const detector = path.resolve(o.detector ?? path.join(RAIZ, 'src/detector.js'))
  if (!existsSync(detector)) throw new Error(`no existe el detector ${detector}`)
  const samples = path.resolve(o.samples ?? carpetaSamples())
  const dirs = [...(o.fixtures ? [path.resolve(o.fixtures)] : []), path.join(RAIZ, 'test/fixtures')]

  const res = {}
  const cola = elegidas.filter(n => {
    if (n !== RESERVADA || o.reservada) return true
    res[n] = { estado: 'RESERVADA', detalle: 'no ejecutada' }
  })
  await Promise.all(Array.from({ length: MAX_PROCESOS }, async () => {
    for (let n; (n = cola.shift());) {
      console.error(`… ${n}`)
      res[n] = await enProceso({ nombre: n, detector, dirs, samples, fps })
    }
  }))

  console.log(informe(res, { ocultar: false }))
  const completa = !o.partidas && detector === path.join(RAIZ, 'src/detector.js')
  const destino = o.salida ?? (completa ? path.join(RAIZ, 'docs/resultados.md') : null)
  if (destino) writeFileSync(destino, `# Resultados\n\nGenerado con \`node tools/evaluar.js\`, a ${fps} fotogramas por segundo.\n\n${informe(res, { ocultar: !o.salida })}`)
  if (Object.values(res).some(r => !['EXACTO', 'OK', 'RESERVADA'].includes(r.estado))) process.exitCode = 1
}

if (process.argv[2] === '--hijo') {
  process.once('message', async tarea => {
    let r
    try { r = await evaluar(tarea) } catch (e) { r = { estado: 'ERROR', detalle: e?.message ?? String(e) } }
    process.send(r, () => process.exit())
  })
} else if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(e.message); process.exitCode = 2 })
}
