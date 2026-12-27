#!/usr/bin/env node
// Graba la app real analizando un vídeo y deja un mp4 con rótulos. Falla si la partida grabada no coincide con su PGN.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { carpetaSamples, comparar, jugadasDePgn } from './evaluar.js'

const RAIZ = path.resolve(import.meta.dirname, '..')
const { values: o } = parseArgs({ options: {
  partida: { type: 'string', default: 'synth_diag1' },
  app: { type: 'string', default: RAIZ },
  fixtures: { type: 'string', default: path.join(RAIZ, 'test/fixtures') },
  salida: { type: 'string', default: path.join(RAIZ, 'demo/demo.mp4') },
} })
if (o.partida === 'real2') throw new Error('real2 no tiene licencia: no se puede usar en la demo')

const fx = JSON.parse(readFileSync(path.join(o.fixtures, `${o.partida}.json`), 'utf8'))
const esperadas = jugadasDePgn(readFileSync(path.join(o.fixtures, `${o.partida}.pgn`), 'utf8')).map(m => m.san)
const video = path.join(carpetaSamples(), path.basename(fx.video))
const VISTA = { width: 1280, height: 880 }
const CORREGIR_EN = 4 // medias jugadas antes de enseñar la corrección
const RAPIDO = 4 // velocidad de los tramos entre la corrección y el final del vídeo
const tmp = mkdtempSync(path.join(tmpdir(), 'demo-'))

const servidor = await createServer({ root: path.resolve(o.app), cacheDir: path.join(tmp, 'vite'), server: { port: 0 }, logLevel: 'error' })
let navegador
try {
  await servidor.listen()
  navegador = await chromium.launch()
  const contexto = await navegador.newContext({ viewport: VISTA, locale: 'es-ES', recordVideo: { dir: tmp, size: VISTA } })
  const page = await contexto.newPage()
  const inicio = Date.now()
  const fallos = []
  page.on('pageerror', e => fallos.push(e.message))

  // Rótulo y puntero: es lo único que se añade a la app.
  await page.addInitScript(() => addEventListener('DOMContentLoaded', () => {
    const r = Object.assign(document.createElement('div'), { id: 'rotulo' })
    r.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9;padding:14px 24px;background:#10201af2;color:#fff;font:600 22px system-ui;text-align:center;white-space:pre-line;pointer-events:none'
    const p = document.createElement('div')
    p.style.cssText = 'position:fixed;left:-40px;top:0;z-index:10;width:22px;height:22px;margin:-11px;border-radius:50%;background:#f3c33ccc;border:2px solid #17251f;pointer-events:none'
    document.body.append(r, p)
    addEventListener('mousemove', e => { p.style.left = e.clientX + 'px'; p.style.top = e.clientY + 'px' }, true)
  }))
  const rotulo = async (texto, ms = 0) => {
    await page.evaluate(t => { document.getElementById('rotulo').textContent = t }, texto)
    await page.waitForTimeout(ms)
  }
  const ir = async sel => {
    const l = page.locator(sel)
    await l.scrollIntoViewIfNeeded()
    const b = await l.boundingBox()
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 20 })
  }
  const pulsar = async sel => { await ir(sel); await page.waitForTimeout(250); await page.click(sel) }
  const jugadas = () => page.locator('#moves button').count()

  await page.goto(servidor.resolvedUrls.local[0])
  await rotulo('digichess: graba un tablero real y obtén la partida en PGN', 3500)

  await rotulo(`1. Abre un vídeo o usa la cámara${fx.synthetic ? ' (este vídeo es sintético)' : ''}`)
  await ir('label[for=video-file]')
  await page.waitForTimeout(1500)
  await page.setInputFiles('#video-file', video)
  await page.waitForSelector('[data-screen=calibrate]')

  await rotulo('2. Marca las cuatro esquinas: a8, h8, h1, a1', 1000)
  const caja = await page.locator('#overlay').boundingBox()
  for (const [x, y] of fx.corners) {
    await page.mouse.move(caja.x + x * caja.width / fx.width, caja.y + y * caja.height / fx.height, { steps: 20 })
    await page.waitForTimeout(250)
    await page.mouse.down()
    await page.mouse.up()
    await page.waitForTimeout(250)
  }
  await rotulo('La rejilla debe caer sobre las casillas', 2500)
  await pulsar('#start')
  await page.waitForSelector('[data-screen=game]')
  await rotulo('3. Las jugadas se apuntan solas')
  await ir('#pause')

  // Sigue el vídeo hasta la condición; si la app pregunta, elige la opción que dice el PGN.
  let dudas = 0
  let enCurso = 'Las jugadas se apuntan solas'
  const tramos = [] // [inicio, fin] en segundos, a cámara rápida
  const ahora = () => (Date.now() - inicio) / 1000
  const seguir = async condicion => {
    const limite = Date.now() + 300_000
    while (!(await condicion())) {
      if (Date.now() > limite) throw new Error('la app no avanza')
      if (await page.locator('#error:not([hidden])').count()) throw new Error(await page.locator('#error').innerText())
      if (await page.locator('#notice[data-type=ambiguous]:not([hidden])').count()) {
        dudas++
        tramos.at(-1)?.push(ahora()) // la duda se ve a velocidad normal
        const opcion = `#notice [data-san="${esperadas[await jugadas()]}"]`
        if (!(await page.locator(opcion).count())) throw new Error('la duda no ofrece la jugada correcta')
        await rotulo('Si hay duda, la app pregunta', 2000)
        await pulsar(opcion)
        await rotulo(enCurso)
        if (tramos.length) tramos.push([ahora()])
        await ir('#pause')
      }
      await page.waitForTimeout(20)
    }
  }

  // Se pausa justo tras una jugada: corregir con la mano encima del tablero podría perder la siguiente.
  await seguir(async () => (await jugadas()) >= CORREGIR_EN)
  await page.click('#pause')
  await rotulo('4. ¿Un error? Pausa, deshaz la última jugada…', 2000)
  const ultima = await page.locator('#moves button').last().getAttribute('data-san')
  await pulsar('#undo')
  await rotulo('…y añade la correcta a mano', 1500)
  await ir('#manual-move')
  await page.selectOption('#manual-move', ultima)
  await page.waitForTimeout(1000)
  await pulsar('#add-move')
  await page.waitForTimeout(1200)
  await pulsar('#pause')
  enCurso = `El análisis sigue donde estaba (a cámara rápida, ×${RAPIDO})`
  await rotulo(enCurso)
  tramos.push([ahora()])
  await seguir(async () => (await page.getAttribute('#status', 'data-state')) === 'finished')
  tramos.at(-1).push(ahora())
  await rotulo('Vídeo terminado', 1500)

  await rotulo('5. Revive la partida jugada a jugada')
  await pulsar('#first')
  await page.waitForTimeout(700)
  await ir('#next')
  for (let i = 0; i < 8; i++) { await page.click('#next'); await page.waitForTimeout(600) }
  await pulsar('#last')
  await page.waitForTimeout(1000)

  await rotulo('6. Descarga el PGN')
  await ir('#download')
  const [descarga] = await Promise.all([page.waitForEvent('download'), page.click('#download')])
  const pgn = readFileSync(await descarga.path(), 'utf8')
  await rotulo(`${descarga.suggestedFilename()}\n${pgn.split('\n\n').at(-1).trim()}`, 5000)

  const r = comparar(esperadas, jugadasDePgn(pgn).map(m => m.san))
  if (fallos.length) throw new Error(`errores en la página: ${fallos.join('; ')}`)
  if (!r.exacto) throw new Error(`el PGN de la demo no coincide: ${r.diferencia}`)

  console.log(`PGN exacto (${r.total} medias jugadas), ${dudas} dudas`)
  await contexto.close() // termina de escribir el webm
  mkdirSync(path.dirname(path.resolve(o.salida)), { recursive: true })
  const ahorro = tramos.map(([a, b]) => `clip(T-${a},0,${b - a})*${1 - 1 / RAPIDO}`).join('+')
  const ritmo = `setpts='(T-(${ahorro}))/TB'`
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', await page.video().path(), '-vf', ritmo, '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '25', '-movflags', '+faststart', o.salida])
  console.log(o.salida)
} finally {
  await navegador?.close()
  await servidor.close()
  rmSync(tmp, { recursive: true, force: true })
}
