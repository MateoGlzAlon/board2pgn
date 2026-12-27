// Recorre la app en Chromium con el doble del detector: npm run test:app [carpeta para capturas]
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chess } from 'chess.js'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const out = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'digichess-'))
const clip = join(out, 'clip.webm')
// El brillo sube con el tiempo (20 por segundo): así se comprueba que cada fotograma es el de su instante.
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=640x480:r=30:d=8',
  '-vf', "geq=lum='16+20*T':cb=128:cr=128", '-c:v', 'libvpx', '-b:v', '1M', clip])

const server = await createServer({ mode: 'doble', logLevel: 'error', server: { port: 0 } })
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
const CORNERS = [[120, 60], [520, 60], [600, 440], [40, 440]]
const errors = []

async function open(size, path = '') {
  const context = await browser.newContext({ viewport: size, hasTouch: size.width < 500, permissions: ['camera'], deviceScaleFactor: 2 })
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  page.on('pageerror', e => errors.push(e.message))
  page.on('dialog', d => d.accept())
  await page.goto(url + path)
  return page
}
const shot = (page, name) => page.screenshot({ path: join(out, name + '.png'), fullPage: true })
const sans = page => page.locator('#moves button').evaluateAll(bs => bs.map(b => b.dataset.san))
const noOverflow = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'desborda a lo ancho')

async function wholeGame(name, size) {
  const page = await open(size)
  await shot(page, `${name}-1-inicio`)
  await noOverflow(page)
  await page.setInputFiles('#video-file', clip)
  await page.locator('[data-screen=calibrate]').waitFor()
  const box = await page.locator('#overlay').boundingBox()
  const at = ([x, y]) => [box.x + x * box.width / 640, box.y + y * box.height / 480]
  const tap = p => size.width < 500 ? page.touchscreen.tap(...at(p)) : page.mouse.click(...at(p))
  for (const c of [CORNERS[0], CORNERS[1], CORNERS[2]]) await tap(c)
  assert.ok(await page.locator('#start').isDisabled())
  await tap([80, 400])
  await page.mouse.move(...at([80, 400]))
  await page.mouse.down()
  await page.mouse.move(...at(CORNERS[3]), { steps: 5 })
  await page.mouse.up()
  await shot(page, `${name}-2-calibrar`)
  await noOverflow(page)
  await page.click('#start')

  await page.locator('#notice[data-type=ambiguous]').waitFor()
  const reg = () => page.evaluate(() => globalThis.registroDoble)
  ;(await reg()).corners.flat().forEach((n, i) => assert.ok(Math.abs(n - CORNERS.flat()[i]) < 3, `esquina desplazada: ${n} en vez de ${CORNERS.flat()[i]}`))
  await shot(page, `${name}-3-duda`)
  const waiting = (await reg()).frames.length
  await page.waitForTimeout(400)
  assert.equal((await reg()).frames.length, waiting, 'el vídeo espera la respuesta')
  await page.click('#notice [data-san=Nc6]')
  await page.locator('#notice[data-type=illegal]').waitFor()
  await page.locator('#status[data-state=finished]').waitFor()
  await shot(page, `${name}-4-ilegal`)
  await noOverflow(page)
  await page.click('#notice [data-san=Bb5]')
  assert.deepEqual(await sans(page), ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'])

  const { frames } = await reg()
  frames.forEach(([t, gray], i) => {
    if (i) assert.ok(t > frames[i - 1][0] && t - frames[i - 1][0] <= 190, `hueco en ${t}`)
    if (t < 7900) assert.ok(Math.abs(gray - t / 1000 * 20 * 255 / 219) < 4, `fotograma equivocado en ${t}: ${gray}`)
  })
  assert.ok(Math.abs(frames.at(-1)[0] - 8000) < 60)
  assert.equal(await page.evaluate(() => globalThis.detectoresCreados), 1, 'StrictMode no duplica el detector')

  await page.click('#undo')
  assert.equal((await sans(page)).length, 4)
  await page.selectOption('#manual-move', 'Bc4')
  await page.click('#add-move')
  await page.click('#first')
  assert.ok(await page.locator('#prev').isDisabled())
  await page.click('#next')
  assert.equal(await page.locator('[data-square=e4] [data-piece=wp]').count(), 1)

  await page.fill('#white', 'Ana')
  await page.selectOption('#result', '1-0')
  await page.reload()
  await page.click('#open-saved')
  assert.deepEqual(await sans(page), ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'])
  await page.click('#undo')
  await page.selectOption('#manual-move', 'Bb5')
  await page.click('#add-move')
  await shot(page, `${name}-5-guardada`)
  await noOverflow(page)
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#download')])
  const chess = new Chess()
  chess.loadPgn(readFileSync(await file.path(), 'utf8'))
  assert.deepEqual(chess.history(), ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'])
  assert.equal(chess.getHeaders().White, 'Ana')
  assert.equal(chess.getHeaders().Result, '1-0')

  // reanudar con la cámara desde la partida guardada, y colocar las esquinas solo con teclado
  await page.evaluate(() => { globalThis.guion = [[1, { type: 'move', san: 'a6' }]] })
  await page.click('#go-home')
  await page.click('#use-camera')
  await page.locator('[data-screen=calibrate]').waitFor()
  await page.focus('#place-corners')
  await page.keyboard.press('Enter')
  const x = () => page.locator('.corner').first().getAttribute('transform')
  const before = await x()
  await page.keyboard.press('ArrowRight')
  assert.notEqual(await x(), before)
  await page.focus('#start')
  await page.keyboard.press('Enter')
  await page.locator('#moves [data-san=a6]').waitFor()
  assert.equal((await sans(page)).length, 6)
  assert.equal(await page.evaluate(() => globalThis.detectoresCreados), 1)
  await shot(page, `${name}-6-camara`)
  const track = await page.evaluateHandle(() => document.querySelector('#video').srcObject.getTracks()[0])
  await page.click('#go-home')
  assert.equal(await track.evaluate(t => t.readyState), 'ended', 'la cámara se apaga al salir')
  const stopped = (await reg()).frames.length
  await page.waitForTimeout(400)
  assert.equal((await reg()).frames.length, stopped, 'el bucle se detiene al salir')
  await page.context().close()
}

// Arrastrar con el dedo en una pantalla baja: la página podría desplazarse y soltar la esquina.
async function touchDrag() {
  const page = await open({ width: 390, height: 500 })
  await page.setInputFiles('#video-file', clip)
  await page.click('#place-corners')
  const spot = async i => {
    const b = await page.locator('.corner .center').nth(i).boundingBox()
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  }
  const from = await spot(0)
  const scroll = await page.evaluate(() => scrollY)
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, dy) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: from.x, y: from.y + dy }] })
  await touch('touchStart', 0)
  for (let dy = 5; dy <= 80; dy += 5) await touch('touchMove', dy)
  await touch('touchEnd')
  const to = await spot(0)
  assert.equal(await page.evaluate(() => scrollY), scroll, 'la página se ha desplazado al arrastrar')
  assert.ok(Math.abs(to.y - from.y - 80) < 3, `la esquina se ha movido ${to.y - from.y} px en vez de 80`)
  await page.context().close()
}

async function cornersFromUrl() {
  const page = await open({ width: 390, height: 844 }, '?corners=' + CORNERS.flat())
  await page.setInputFiles('#video-file', clip)
  await page.locator('[data-screen=game]').waitFor()
  assert.deepEqual(await page.evaluate(() => globalThis.registroDoble.corners), CORNERS)
  await page.click('#go-home')
  await page.setInputFiles('#video-file', { name: 'x.mp4', mimeType: 'video/mp4', buffer: Buffer.from('nada') })
  await page.locator('#error', { hasText: 'no puede leer' }).waitFor()
}

try {
  await Promise.all([
    wholeGame('movil', { width: 390, height: 844 }),
    wholeGame('escritorio', { width: 1440, height: 900 }),
    cornersFromUrl(),
    touchDrag(),
  ])
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
console.log('App correcta. Capturas en', out)
