// Walks through the app in Chromium with the fake detector: npm run test:app [screenshot folder]
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Chess } from 'chess.js'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { boardProjection, turnCorners } from '../src/corners.js'

const CORNERS = [[120, 60], [520, 60], [600, 440], [40, 440]]
const out = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'digichess-'))
const clip = join(out, 'clip.webm')
// Brightness rises with time (20 per second), which proves each frame belongs to its timestamp.
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=640x480:r=30:d=8',
  '-vf', "geq=lum='16+20*T':cb=128:cr=128", '-c:v', 'libvpx', '-b:v', '1M', clip])

// White, a hand over the board, from second 5 to 7 and from 8 to 20.
const covered = join(out, 'covered.webm')
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=640x480:r=30:d=23',
  '-vf', "geq=lum='if(between(T,5,7)+between(T,8,20),235,16)':cb=128:cr=128", '-c:v', 'libvpx', '-b:v', '1M', covered])

// Blue: the fake detector misses some moves.
const gap = join(out, 'gap.webm')
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=blue:s=640x480:r=30:d=8', '-c:v', 'libvpx', '-b:v', '1M', gap])

// The fake detector gets lost: green, looking again helps; red, it does not.
const [found, foundLate, stuck] = [['lime', 8], ['lime', 5], ['red', 14]].map(([color, length]) => {
  const video = join(out, `${color}-${length}.webm`)
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `color=${color}:s=640x480:r=30:d=${length}`, '-c:v', 'libvpx', '-b:v', '1M', video])
  return video
})

// Eight pictures a second: at 0.1x each one takes more than a second.
const sparse = join(out, 'sparse.webm')
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=640x480:r=8:d=1.5', '-c:v', 'libvpx', '-b:v', '1M', sparse])

const audio = join(out, 'audio.webm')
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=d=2', '-c:a', 'libopus', audio])
// Cut at 40%, with the index first so that the browser still opens it.
const damaged = join(out, 'damaged.mp4')
execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x480:r=30:d=8', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', damaged])
const whole = readFileSync(damaged)
writeFileSync(damaged, whole.subarray(0, whole.length * 0.4))

// A still board in the initial position, with grey round pieces, filmed after turning it 0, 90, 180 and 270 degrees.
const boards = [0, 1, 2, 3].map(turns => {
  const at = boardProjection(turnCorners(CORNERS, turns)), px = Buffer.alloc(640 * 480, 110), n = 1600
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const u = i / n * 8, v = j / n * 8, row = Math.floor(v)
    const piece = (row < 2 || row > 5) && Math.hypot(u % 1 - 0.5, v % 1 - 0.5) < 0.33
    const [x, y] = at(u / 8, v / 8).map(Math.floor)
    px[y * 640 + x] = piece ? (row < 2 ? 35 : 215) : (Math.floor(u) + row) % 2 ? 80 : 190
  }
  const picture = join(out, `board-${turns}.pgm`), video = join(out, `board-${turns}.webm`)
  writeFileSync(picture, Buffer.concat([Buffer.from('P5 640 480 255\n'), px]))
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-loop', '1', '-framerate', '10', '-t', '1', '-i', picture, '-c:v', 'libvpx', '-b:v', '4M', '-pix_fmt', 'yuv420p', video])
  return video
})

const server = await createServer({ mode: 'fake', logLevel: 'error', server: { port: 0 } })
await server.listen()
const url = server.resolvedUrls.local[0]
const browser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
const errors = []

const isPhone = size => Math.min(size.width, size.height) < 500

async function open(size, path = '') {
  const context = await browser.newContext({ viewport: size, hasTouch: isPhone(size), permissions: ['camera'], deviceScaleFactor: 2 })
  const page = await context.newPage()
  page.setDefaultTimeout(20000)
  page.on('pageerror', e => errors.push(e.message))
  page.on('dialog', d => { errors.push(`browser dialog: ${d.message()}`); d.dismiss() })
  page.on('worker', w => { if (w.url().includes('detector-worker')) page.workersStarted = (page.workersStarted ?? 0) + 1 })
  await page.goto(url + path)
  return page
}
const shot = (page, name) => page.screenshot({ path: join(out, name + '.png'), fullPage: true })
const sans = page => page.locator('#moves button').evaluateAll(bs => bs.map(b => b.dataset.san))
// fixes go through the worker, so the list changes a moment after the click
const waitMoves = (page, list) => page.waitForFunction(list =>
  [...document.querySelectorAll('#moves button')].map(b => b.dataset.san).join() === list.join(), list)
const noOverflow = async page => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflows sideways')

// The page can move when its texts change, so the picture is located again for every press.
async function onPicture(page, [x, y]) {
  const box = await page.locator('#overlay').boundingBox()
  return [box.x + x * box.width / 640, box.y + y * box.height / 480]
}
async function tapPicture(page, points) {
  const touch = isPhone(page.viewportSize())
  for (const p of points) {
    const at = await onPicture(page, p)
    await (touch ? page.touchscreen.tap(...at) : page.mouse.click(...at))
  }
}
const marks = page => page.locator('.corner').evaluateAll(gs => gs.map(g => g.getAttribute('transform').match(/[-\d.]+/g).slice(0, 2).map(Number)))
const off = (a, b) => a.length === b.length ? Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1]))) : Infinity

const dialogClosed = page => page.waitForFunction(() => !document.querySelector('dialog[open]'))
async function addMove(page, san) {
  const { from, to } = new Chess(await fen(page)).move(san)
  await page.click('#open-add')
  await drag(page, from, to)
}
// Position on the digital board, White or Black to move according to the moves before it.
const fen = page => page.evaluate(() => {
  const at = [...document.querySelectorAll('#moves button')].findIndex(b => b.hasAttribute('aria-current')) + 1
  const rows = '87654321'.split('').map(r => 'abcdefgh'.split('').map(f => {
    const piece = document.querySelector(`#game [data-square=${f}${r}] [data-piece]`)?.dataset.piece
    return !piece ? '1' : piece[0] === 'w' ? piece[1].toUpperCase() : piece[1]
  }).join(''))
  return `${rows.join('/').replace(/1+/g, s => s.length)} ${at % 2 ? 'b' : 'w'} - - 0 1`
})
async function drag(page, from, to) {
  const middle = async square => {
    const b = await page.locator(`#game [data-square=${square}] > rect`).first().boundingBox()
    return [b.x + b.width / 2, b.y + b.height / 2]
  }
  await page.mouse.move(...await middle(from))
  await page.mouse.down()
  await page.mouse.move(...await middle(to), { steps: 4 })
  await page.mouse.up()
}
async function savePgn(page, { white, result } = {}) {
  await page.click('#save')
  if (white) await page.fill('dialog[open] #white', white)
  if (result) await page.selectOption('dialog[open] #result', result)
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#download')])
  await dialogClosed(page)
  const chess = new Chess()
  chess.loadPgn(readFileSync(await file.path(), 'utf8'))
  return chess
}
async function pressSquares(page, ...squares) {
  for (const square of squares) await page.click(`[data-square=${square}]`)
}
async function seed(page, line) {
  const chess = new Chess()
  const moves = line.split(' ').map(san => { const { from, to } = chess.move(san); return { san, from, to } })
  await page.evaluate(moves => { localStorage.digichess = JSON.stringify({ moves, white: '', black: '', result: '*', date: '2026-12-28' }) }, moves)
  await page.reload()
  return moves.map(m => m.san)
}

async function wholeGame(name, size) {
  const page = await open(size)
  await shot(page, `${name}-1-home`)
  await noOverflow(page)
  await page.setInputFiles('#video-file', clip)
  await page.locator('[data-screen=calibrate]').waitFor()
  await tapPicture(page, [CORNERS[2], CORNERS[0], CORNERS[1]])
  assert.ok(await page.locator('#start').isDisabled())
  assert.equal(await page.locator('#rotate-corners').count(), 0)
  await tapPicture(page, [[80, 400]])
  await page.locator('#start:enabled').waitFor()
  await page.mouse.move(...await onPicture(page, [80, 400]))
  await page.mouse.down()
  await page.mouse.move(...await onPicture(page, CORNERS[3]), { steps: 5 })
  await page.mouse.up()
  await shot(page, `${name}-2-calibrate`)
  await noOverflow(page)
  await page.click('#start')

  await page.locator('#notice[data-type=ambiguous]').waitFor()
  const reg = () => page.workers().at(-1).evaluate(() => globalThis.fakeLog)
  ;(await reg()).corners.flat().forEach((n, i) => assert.ok(Math.abs(n - CORNERS.flat()[i]) < 3, `corner off: ${n} instead of ${CORNERS.flat()[i]}`))
  await shot(page, `${name}-3-doubt`)
  const waiting = (await reg()).frames.length
  await page.waitForTimeout(400)
  assert.equal((await reg()).frames.length, waiting, 'the video waits for the answer')
  await page.click('#notice [data-san=Nc6]')
  await page.locator('#notice[data-type=illegal]').waitFor()
  await page.locator('#status[data-state=finished]').waitFor()
  await shot(page, `${name}-4-illegal`)
  await noOverflow(page)
  await page.click('#notice [data-san=Bb5]')
  await waitMoves(page, ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'])

  const { frames } = await reg()
  frames.forEach(([t, gray], i) => {
    if (i) assert.ok(t > frames[i - 1][0] && t - frames[i - 1][0] <= 190, `gap at ${t}`)
    if (t < 7900) assert.ok(Math.abs(gray - t / 1000 * 20 * 255 / 219) < 4, `wrong frame at ${t}: ${gray}`)
  })
  assert.ok(Math.abs(frames.at(-1)[0] - 8000) < 60)
  assert.equal(page.workersStarted, 1, 'StrictMode must not create two detectors')

  await page.click('#undo')
  await waitMoves(page, ['e4', 'e5', 'Nf3', 'Nc6'])
  await pressSquares(page, 'f1', 'c4')
  await waitMoves(page, ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'])
  await page.click('#first')
  assert.ok(await page.locator('#prev').isDisabled())
  await page.click('#next')
  assert.equal(await page.locator('[data-square=e4] [data-piece=wp]').count(), 1)

  await savePgn(page, { white: 'Ann', result: '1-0' })
  await page.reload()
  await page.click('#open-saved')
  assert.deepEqual(await sans(page), ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'])
  await page.click('#undo')
  await waitMoves(page, ['e4', 'e5', 'Nf3', 'Nc6'])
  await addMove(page, 'Bb5')
  await shot(page, `${name}-5-saved`)
  await noOverflow(page)
  const chess = await savePgn(page)
  assert.deepEqual(chess.history(), ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'])
  assert.equal(chess.getHeaders().White, 'Ann')
  assert.equal(chess.getHeaders().Result, '1-0')

  // resume the saved game with the camera, placing the corners by keyboard only
  await page.click('#go-home')
  await page.click('#resume-camera')
  await page.locator('[data-screen=calibrate]').waitFor()
  await page.focus('#place-corners')
  await page.keyboard.press('Enter')
  const x = () => page.locator('.corner').first().getAttribute('transform')
  const before = await x()
  await page.keyboard.press('ArrowRight')
  assert.notEqual(await x(), before)
  await page.focus('#start')
  await page.keyboard.press('Enter')
  await page.locator('dialog[open] #board').waitFor()
  await page.click('#confirm-ok')
  await page.locator('#moves button').nth(5).waitFor()
  assert.equal((await sans(page)).length, 6)
  assert.equal(page.workersStarted, 2)
  await shot(page, `${name}-6-camera`)
  const track = await page.evaluateHandle(() => document.querySelector('#video').srcObject.getTracks()[0])
  await page.click('#go-home')
  assert.equal(await track.evaluate(t => t.readyState), 'ended', 'the camera turns off on leaving')
  await page.waitForTimeout(100)
  assert.equal(page.workers().length, 0, 'the detector stops on leaving')
  await page.context().close()
}

async function fitCorners() {
  const page = await open({ width: 390, height: 844 })
  const rough = CORNERS.map(([x, y], i) => [x + [9, -8, 7, -9][i], y + [8, 9, -8, -7][i]])
  for (const [turns, order] of [[0, [0, 1, 2, 3]], [0, [2, 0, 3, 1]], [1, [3, 1, 0, 2]], [2, [1, 3, 2, 0]], [3, [0, 2, 1, 3]]]) {
    await page.setInputFiles('#video-file', boards[turns])
    await page.locator('[data-screen=calibrate]').waitFor()
    await tapPicture(page, order.map(i => rough[i]))
    await page.locator('#start:enabled').waitFor()
    const wanted = turnCorners(CORNERS, turns), found = await marks(page)
    assert.ok(off(found, wanted) < 3, `board turned ${turns * 90}, taps ${order}: ${JSON.stringify(found)}`)
    await noOverflow(page)
    if (turns === 1) await shot(page, 'phone-7-turned')
    if (turns === 2) {
      await page.click('#start')
      await page.waitForFunction(() => document.querySelector('#progress')?.value > 0)
      const { corners } = await page.workers().at(-1).evaluate(() => globalThis.fakeLog)
      assert.ok(off(corners, wanted) < 3, 'the detector gets the turned corners')
    }
    await page.click('#go-home')
    if (await page.locator('#saved').count()) {
      await page.click('#delete-saved')
      await page.click('#confirm-ok')
      await page.locator('#saved').waitFor({ state: 'detached' })
    }
  }

  await page.setInputFiles('#video-file', boards[0])
  await page.locator('[data-screen=calibrate]').waitFor()
  await tapPicture(page, rough)
  await page.locator('#start:enabled').waitFor()
  const before = await marks(page)
  await page.click('#rotate-corners')
  assert.deepEqual(await marks(page), turnCorners(before, 1), 'one press turns the board 90 degrees')
  for (let i = 0; i < 3; i++) await page.click('#rotate-corners')
  assert.deepEqual(await marks(page), before, 'four presses bring it back')
  await page.locator('.corner').first().focus()
  await page.keyboard.press('Shift+ArrowRight')
  await page.waitForTimeout(500)
  assert.ok(off(await marks(page), CORNERS) > 15, 'a change by hand is not fitted again')
  await page.click('#clear-corners')
  assert.equal(await page.locator('.corner').count(), 0)

  // corners placed by the app are only a start: they are fitted when the player asks
  await page.click('#go-home')
  await page.setInputFiles('#video-file', boards[1])
  await page.click('#place-corners')
  await page.locator('h2', { hasText: 'Drag each ring to a corner' }).waitFor()
  assert.ok(await page.locator('#start').isEnabled())
  assert.equal(await page.locator('#rotate-corners').count(), 0)
  for (let i = 0; i < 4; i++) {
    await page.mouse.move(...await onPicture(page, (await marks(page))[i]))
    await page.mouse.down()
    await page.mouse.move(...await onPicture(page, rough[i]), { steps: 5 })
    await page.mouse.up()
  }
  assert.ok(off(await marks(page), rough) < 3, 'the corners stay where they are dropped')
  await page.click('#fit-corners')
  await page.locator('#rotate-corners:enabled').waitFor()
  assert.equal(await page.locator('#fit-corners').count(), 0)
  assert.ok(off(await marks(page), turnCorners(CORNERS, 1)) < 3, 'Fit the grid snaps and turns the corners')
  await page.context().close()
}

// Opening the camera or a video starts a new game, so a saved one needs a confirmation.
async function replaceSaved() {
  const page = await open({ width: 390, height: 844 })
  const saved = await seed(page, 'd4 d5 c4')
  const stored = () => page.evaluate(() => JSON.parse(localStorage.digichess ?? '{"moves":[]}').moves.map(m => m.san))
  for (const ask of [() => page.click('#use-camera'), () => page.setInputFiles('#video-file', clip), () => page.click('#delete-saved')]) {
    await ask()
    await page.click('#confirm-cancel')
    await dialogClosed(page)
    await page.waitForTimeout(200)
    assert.equal(await page.locator('[data-screen=home]').count(), 1)
    assert.deepEqual(await stored(), saved, 'cancelling keeps the saved game')
  }
  await page.setInputFiles('#video-file', clip)
  await page.click('#confirm-ok')
  await page.locator('[data-screen=calibrate]').waitFor()
  await page.click('#go-home')
  await page.click('#use-camera')
  await page.click('#confirm-ok')
  await page.click('#place-corners')
  await page.click('#start')
  await waitMoves(page, ['e4'])
  await page.click('#go-home')
  await page.click('#delete-saved')
  await page.click('#confirm-ok')
  await page.locator('#saved').waitFor({ state: 'detached' })
  assert.deepEqual(await stored(), [])
  await page.context().close()
}

async function boardAndKeys() {
  const page = await open({ width: 1280, height: 800 })
  const line = await seed(page, 'a4 b5 axb5 a6 bxa6 Bb7 axb7 Nc6')
  await page.click('#open-saved')
  await pressSquares(page, 'g1', 'g5')
  assert.deepEqual(await sans(page), line, 'an illegal move is not played')
  await page.locator('#notice[data-type=illegal]', { hasText: 'The knight cannot go from g1 to g5' }).waitFor()
  await drag(page, 'd7', 'd5')
  await page.locator('#notice[data-type=illegal]', { hasText: "It is White's turn" }).waitFor()
  await shot(page, 'desktop-7-illegal')
  await page.click('#notice .quiet')
  await page.locator('#notice').waitFor({ state: 'detached' })
  await drag(page, 'g1', 'f3')
  await waitMoves(page, [...line, 'Nf3'])
  await page.click('#undo')
  await waitMoves(page, line)
  await pressSquares(page, 'b7', 'a8')
  await page.locator('#notice').waitFor()
  const options = await page.locator('#notice [data-san]').evaluateAll(bs => bs.map(b => b.dataset.san).sort())
  assert.deepEqual(options, ['bxa8=B', 'bxa8=N', 'bxa8=Q', 'bxa8=R'])
  await shot(page, 'desktop-8-promotion')
  await page.click('#notice [data-san="bxa8=N"]')
  await waitMoves(page, [...line, 'bxa8=N'])
  assert.equal(await page.locator('[data-square=a8] [data-piece=wn]').count(), 1)
  assert.equal(await page.locator('#notice').count(), 0)
  await pressSquares(page, 'd7', 'd5')
  await waitMoves(page, [...line, 'bxa8=N', 'd5'])

  const current = () => page.evaluate(() => [...document.querySelectorAll('#moves button')].findIndex(b => b.hasAttribute('aria-current')) + 1)
  const press = async (key, ply) => {
    await page.keyboard.press(key)
    assert.equal(await current(), ply, `${key} goes to move ${ply}`)
  }
  await press('ArrowRight', 10)
  await press('ArrowLeft', 9)
  await press('ArrowLeft', 8)
  assert.equal(await page.locator('[data-square=b7] [data-piece=wp]').count(), 1)
  await press('ArrowRight', 9)
  await page.click('#save')
  await page.focus('#white')
  await press('ArrowLeft', 9)
  await page.focus('#download')
  await press('ArrowLeft', 9)
  await page.keyboard.press('Escape')
  await dialogClosed(page)
  await page.click('#first')
  await press('ArrowLeft', 0)
  await press('ArrowRight', 1)
  await page.context().close()
}

// What a player needs must be on the screen without scrolling, and not covered by anything.
// A slow video gives the same pictures to the detector, also with few pictures a second, that take longer to come.
async function slowVideo() {
  const page = await open({ width: 1280, height: 800 }, '?corners=' + CORNERS.flat())
  await page.evaluate(() => {
    globalThis.jumps = 0
    document.querySelector('#video').addEventListener('seeking', e => { if (e.target.currentTime > 0) globalThis.jumps++ })
  })
  await page.setInputFiles('#video-file', sparse)
  await setSpeed(page, '0.1')
  await page.locator('#status[data-state=finished]').waitFor({ timeout: 60000 })
  assert.ok(await page.evaluate(() => globalThis.jumps) <= 2, 'it plays, without jumping over a picture that is late')
  const times = await page.workers()[0].evaluate(() => globalThis.fakeLog.frames.map(f => f[0]))
  assert.ok(times.length >= 8 && times.every((t, i) => !i || (t > times[i - 1] && t - times[i - 1] < 230)), `frames in order and close together: ${times}`)
  await page.context().close()
}

async function layout(size) {
  const page = await open(size)
  const name = `${size.width}x${size.height}`, problems = []
  const check = async (state, selectors) => {
    await page.evaluate(() => scrollTo(0, 0))
    problems.push(...await page.evaluate(([state, selectors]) => {
      const found = document.documentElement.scrollWidth > innerWidth ? [`${state}: overflows sideways`] : []
      for (const selector of selectors) {
        const el = document.querySelector(selector)
        if (!el) { found.push(`${state}: ${selector} is missing`); continue }
        const { left, top, right, bottom } = el.getBoundingClientRect()
        const spots = [[left + 4, top + 4], [right - 4, top + 4], [left + 4, bottom - 4], [right - 4, bottom - 4], [(left + right) / 2, (top + bottom) / 2]]
        if (left < -0.5 || top < -0.5 || right > innerWidth + 0.5 || bottom > innerHeight + 0.5) {
          found.push(`${state}: ${selector} is off the screen (${[left, top, right, bottom].map(Math.round)})`)
        } else if (!spots.every(spot => el.contains(document.elementFromPoint(...spot)))) found.push(`${state}: ${selector} is covered`)
      }
      return found
    }, [state, selectors]))
    await page.screenshot({ path: join(out, `layout-${name}-${state}.png`) })
  }
  const game = ['#board', '#undo', '#save']

  await check('home', [])
  await page.setInputFiles('#video-file', clip)
  await page.click('#place-corners')
  await page.locator('#start:enabled').waitFor()
  await check('placed', ['#start', '#fit-corners', '#overlay'])
  await page.click('#fit-corners')
  await page.locator('#rotate-corners:enabled').waitFor()
  await check('calibrate', ['#start', '#rotate-corners', '#overlay'])
  await page.click('#start')
  await page.locator('#moves [data-san=e4]').waitFor()
  await check('video', game)
  await page.locator('#notice').waitFor()
  // On an upright phone or tablet the question covers the buttons, never the board.
  await check('doubt', [...size.width < 860 && size.height > 500 ? ['#board'] : game, '#notice [data-san=Nc6]', '#progress'])
  await page.locator('#progress').fill('0.2') // a phone on its side hides the list during a question, but not the line
  await page.locator('#go-on').waitFor()
  await check('back', ['#board', '#go-on', '#progress', '#change', '#save', '#moves [data-san=e4]'])
  if (await page.evaluate(() => { const row = document.querySelector('#controls .row'); return row.scrollWidth > row.clientWidth })) problems.push('back: the buttons of the video do not fit')
  const line = page.locator('#progress'), top = async () => (await line.boundingBox()).y
  const before = await top()
  await page.click('#last')
  if (Math.abs(await top() - before) > 1) problems.push('back: the line of the video moves')
  await line.fill('0.2')
  await page.click('#change')
  await pressSquares(page, 'g1', 'g5')
  await check('change', ['#board', '#notice .quiet'])
  await seed(page, Array(20).fill('Nf3 Nf6 Ng1 Ng8').join(' '))
  await page.click('#open-saved')
  await check('saved', game)
  await page.click('#go-home')
  await page.click('#resume-camera')
  await page.click('#place-corners')
  await page.click('#start')
  await check('position', ['#confirm-ok', 'dialog #board'])
  await page.click('#confirm-ok')
  await page.locator('[data-screen=game]').waitFor()
  await check('long-game', game)
  await page.context().close()
  return problems.map(p => `${name} ${p}`)
}

async function badFiles() {
  const page = await open({ width: 1280, height: 800 }, '?corners=' + CORNERS.flat())
  await page.setInputFiles('#video-file', audio)
  await page.locator('#error', { hasText: 'cannot read' }).waitFor()
  await page.setInputFiles('#video-file', damaged)
  await page.locator('#error', { hasText: 'The video is damaged at 0:0' }).waitFor()
  await page.locator('#status[data-state=error]').waitFor()
  assert.deepEqual(await sans(page), ['e4', 'e5'], 'the moves before the damage are kept')
  await page.click('#undo')
  await waitMoves(page, ['e4'])
  await page.click('#moves [data-san=e4]')
  await page.click('#first')
  await page.click('#go-on')
  await page.click('#confirm-ok')
  await waitMoves(page, ['e4', 'e5'])
  await page.locator('#error', { hasText: 'The video is damaged at 0:0' }).waitFor()
  await page.context().close()
}

// Safari gives no error on a damaged video, it only stops showing new pictures.
async function frozenVideo() {
  const page = await open({ width: 1280, height: 800 }, '?corners=' + CORNERS.flat())
  await page.evaluate(() => { HTMLVideoElement.prototype.requestVideoFrameCallback = () => 0 })
  await page.setInputFiles('#video-file', clip)
  await page.click('#notice [data-san=Nc6]', { timeout: 40000 })
  await page.locator('#error', { hasText: 'The video is damaged at 0:0' }).waitFor()
  assert.deepEqual(await sans(page), ['e4', 'e5', 'Nf3', 'Nc6'])
  await page.context().close()
}

// Notes every list of moves, status and question that is shown.
const watchGame = page => page.evaluate(() => {
  const seen = globalThis.seen = { lists: [], statuses: [], notices: 0 }
  const note = (list, value) => { if (list.at(-1) !== value) list.push(value) }
  new MutationObserver(() => {
    note(seen.lists, [...document.querySelectorAll('#moves button')].map(b => b.dataset.san).join(' '))
    note(seen.statuses, document.querySelector('#status')?.textContent)
    if (document.querySelector('#notice')) seen.notices++
  }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true })
})

// A move is in doubt: the app looks again by itself, and two tries agree that it was another one.
async function looksAgain() {
  const page = await open({ width: 390, height: 844 }, '?retry&corners=' + CORNERS.flat())
  await watchGame(page)
  await page.setInputFiles('#video-file', found)
  await page.locator('#status[data-state=retry]', { hasText: 'Taking another look from 0:02, slower' }).waitFor()
  assert.equal(await page.inputValue('#speed'), '0.5×')
  await shot(page, 'phone-13-retry')
  await page.click('#pause')
  await page.locator('#status', { hasText: 'Paused' }).waitFor()
  await page.click('#pause')
  await page.click('#moves [data-san=e4]') // looking back waits too
  await page.locator('#position', { hasText: 'Move 1, White' }).waitFor()
  await page.waitForTimeout(700)
  assert.deepEqual(await sans(page), ['e4', 'e5', 'Nf3'])
  await page.click('#last')
  await page.locator('#status', { hasText: 'from 0:01' }).waitFor()
  await waitMoves(page, ['e4', 'e5', 'Nc3', 'Nf6'])
  assert.equal(await page.inputValue('#speed'), '1×', 'the chosen speed comes back')
  assert.equal(await page.workers().at(-1).evaluate(() => globalThis.fakeLog.attempt), 2)
  await page.locator('#status[data-state=finished]').waitFor()
  assert.deepEqual(await sans(page), ['e4', 'e5', 'Nc3', 'Nf6', 'd3'])
  const { lists, notices } = await page.evaluate(() => globalThis.seen)
  assert.equal(notices, 0, 'nobody is asked')
  assert.deepEqual(lists.filter(Boolean), ['e4', 'e4 e5', 'e4 e5 Nf3', 'e4 e5 Nc3 Nf6', 'e4 e5 Nc3 Nf6 d3'], 'the list does not flicker')
  await page.context().close()
}

// The video ends in the middle of the tries. Fastest makes them faster too, and reloading the page keeps the game as it was.
async function looksAgainAtTheEnd() {
  const page = await open({ width: 1280, height: 800 }, '?retry&corners=' + CORNERS.flat())
  await page.setInputFiles('#video-file', foundLate)
  await page.locator('#status[data-state=retry]').waitFor()
  await page.reload()
  await page.locator('#saved').waitFor()
  await page.click('#open-saved')
  assert.deepEqual(await sans(page), ['e4', 'e5', 'Nf3'])
  await page.click('#go-home')
  await page.setInputFiles('#video-file', foundLate)
  await page.click('#confirm-ok')
  await page.click('#fastest')
  await page.locator('#status[data-state=retry]').waitFor()
  assert.equal(await page.inputValue('#speed'), '4×')
  await page.locator('#status[data-state=finished]').waitFor()
  assert.deepEqual(await sans(page), ['e4', 'e5', 'Nc3', 'Nf6'])
  assert.equal(await page.inputValue('#speed'), '8×')
  await page.context().close()
}

// No try helps: the first analysis goes on with its notice, once.
async function looksAgainInVain() {
  const page = await open({ width: 1280, height: 800 }, '?retry&corners=' + CORNERS.flat())
  await watchGame(page)
  await page.setInputFiles('#video-file', stuck)
  await page.locator('#status[data-state=retry]').waitFor()
  await page.locator('#notice[data-type=illegal]').waitFor()
  assert.deepEqual(await sans(page), ['e4', 'e5'])
  await waitMoves(page, ['e4', 'e5', 'Nf3'])
  await page.locator('#status[data-state=finished]').waitFor()
  assert.equal(page.workersStarted, 3, 'after two bad tries there cannot be two good ones')
  assert.equal(page.workers().length, 1)
  const { attempt, frames } = await page.workers()[0].evaluate(() => globalThis.fakeLog)
  assert.equal(attempt, 0)
  assert.ok(frames.every(([t], i) => !i || (t > frames[i - 1][0] && t - frames[i - 1][0] < 230)), 'the first analysis misses no picture')
  const { lists, statuses } = await page.evaluate(() => globalThis.seen)
  assert.deepEqual(lists.filter(Boolean), ['e4', 'e4 e5', 'e4 e5 Nf3'])
  assert.deepEqual(statuses.filter(s => /another look/.test(s)).map(s => s.match(/\d:\d\d/)[0]), ['0:02', '0:01'])
  await page.context().close()
}

// A move made by hand ends the search and stays.
async function typesWhileLooking() {
  const page = await open({ width: 1280, height: 800 }, '?retry&corners=' + CORNERS.flat())
  await page.setInputFiles('#video-file', found)
  await page.locator('#status[data-state=retry]').waitFor()
  await addMove(page, 'd6')
  await waitMoves(page, ['e4', 'e5', 'Nf3', 'd6'])
  await page.waitForTimeout(1000)
  assert.equal(await page.locator('#status[data-state=retry]').count(), 0)
  assert.equal(page.workers().length, 1)
  assert.equal((await sans(page))[3], 'd6')
  await page.context().close()
}

// Without ?retry it only tells.
async function onlyTells() {
  const page = await open({ width: 1280, height: 800 }, '?corners=' + CORNERS.flat())
  await watchGame(page)
  await page.setInputFiles('#video-file', found)
  await page.locator('#notice[data-type=illegal]').waitFor()
  await page.locator('#status[data-state=finished]').waitFor()
  assert.deepEqual(await sans(page), ['e4', 'e5', 'Nf3', 'Nc6'])
  assert.equal(page.workersStarted, 1)
  const { statuses } = await page.evaluate(() => globalThis.seen)
  assert.ok(!statuses.some(s => /another look/.test(s)))
  await page.context().close()
}

async function setSpeed(page, value) {
  await page.fill('#speed', value)
  await page.press('#speed', 'Enter')
}

// Faster, but with no gaps between the analyzed frames and still waiting for the answer to a question.
async function fastVideo() {
  const page = await open({ width: 390, height: 844 }, '?corners=' + CORNERS.flat())
  await page.setInputFiles('#video-file', clip)
  for (const [typed, shown] of [['0,4', '0.4'], ['0.25', '0.25'], ['99', '8'], ['0', '0.1'], ['fast', '0.1'], ['', '0.1']]) {
    await setSpeed(page, typed)
    assert.equal(await page.inputValue('#speed'), shown + '×', `typing "${typed}"`)
  }
  await page.press('#speed', 'ArrowUp')
  assert.equal(await page.inputValue('#speed'), '0.25×')
  await page.fill('#speed', '2,5')
  await page.tap('#faster') // counts from what is typed
  assert.equal(await page.inputValue('#speed'), '3×')
  await page.tap('#slower')
  assert.equal(await page.inputValue('#speed'), '2×')
  await page.click('#fastest')
  assert.equal(await page.inputValue('#speed'), '8×')
  await page.locator('#notice[data-type=ambiguous]').waitFor()
  await page.waitForTimeout(500)
  assert.deepEqual(await sans(page), ['e4', 'e5', 'Nf3'], 'the question stops a fast video too')
  await page.click('#notice [data-san=Nc6]')
  await page.locator('#status[data-state=finished]').waitFor()
  assert.equal(await page.inputValue('#speed'), '8×', 'the end of the video is not a slow browser')
  const times = await page.workers()[0].evaluate(() => globalThis.fakeLog.frames.map(f => f[0]))
  assert.ok(times.every((t, i) => !i || (t > times[i - 1] && t - times[i - 1] < 230)), `frames in order and close together: ${times}`)
  await page.context().close()
}

// Safari shows almost no pictures above 2x: the speed goes down to 2x after one jump back, and the list says so.
async function slowBrowser() {
  const page = await open({ width: 1280, height: 800 }, '?corners=' + CORNERS.flat())
  await page.evaluate(() => {
    const proto = HTMLVideoElement.prototype, ask = proto.requestVideoFrameCallback
    proto.requestVideoFrameCallback = function (done) { return this.playbackRate > 2 ? 0 : ask.call(this, done) }
    globalThis.back = 0
    document.querySelector('#video').addEventListener('seeking', e => { if (e.target.currentTime > 0) globalThis.back++ })
  })
  await page.setInputFiles('#video-file', clip)
  await setSpeed(page, '4')
  await page.waitForFunction(() => document.querySelector('#speed').value === '2×')
  assert.ok(await page.locator('#faster').isDisabled())
  await page.click('#notice [data-san=Nc6]')
  await page.locator('#status[data-state=finished]').waitFor()
  assert.ok(await page.evaluate(() => globalThis.back) <= 4, 'the video keeps jumping back')
  assert.equal(await page.inputValue('#speed'), '2×')
  await page.context().close()
}

async function busyCamera() {
  const page = await open({ width: 1280, height: 800 })
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('', 'NotReadableError') } })
  await page.click('#use-camera')
  await page.locator('#error', { hasText: 'The camera is busy' }).waitFor()
  await page.context().close()
}

// With kings ready to castle on both sides, O-O is legal again right after O-O.
async function doubleClick() {
  const page = await open({ width: 1280, height: 800 }, '?corners=' + CORNERS.flat())
  await seed(page, 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6')
  await page.click('#resume-camera')
  await page.click('#pause')
  await page.locator('#status[data-state=paused]').waitFor()
  await page.click('#open-add')
  await page.click('[data-square=e1]')
  const box = await page.locator('[data-square=g1]').boundingBox()
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)
  await page.locator('#moves [data-san=O-O]').first().waitFor()
  await page.waitForTimeout(300)
  assert.equal((await sans(page)).length, 11, 'a double click adds one move')
  await page.context().close()
}

// Going back in the video: the later moves stay until one is changed, and the analysis goes on from there.
async function lookBack() {
  const page = await open({ width: 1280, height: 800 }, '?corners=' + CORNERS.flat())
  await page.setInputFiles('#video-file', clip)
  const second = async t => page.waitForFunction(t => Math.abs(document.querySelector('#video').currentTime - t) < 0.3 && document.querySelector('#video').paused, t)
  const seek = value => page.locator('#progress').fill(String(value))
  const status = text => page.locator('#status', { hasText: text }).waitFor()
  await page.locator('#notice[data-type=ambiguous]').waitFor()
  await page.click('#moves [data-san=e5]')
  await status('Looking back')
  await second(2)
  assert.equal(await page.locator('#notice').count(), 0, 'the question belongs to a later position')
  assert.deepEqual(await sans(page), ['e4', 'e5', 'Nf3'])
  await shot(page, 'desktop-9-back')
  await page.click('#last')
  await page.click('#notice [data-san=Nc6]')
  await page.locator('#status[data-state=finished]').waitFor()

  // wrong second move: e5 was c5
  await seek(0.3)
  await second(2.4)
  assert.equal(await page.locator('#moves [aria-current]').getAttribute('data-san'), 'e5')
  await page.click('#change')
  await drag(page, 'e7', 'e4')
  await page.locator('#notice', { hasText: 'The pawn cannot go from e7 to e4' }).waitFor()
  await page.click('#notice .quiet')
  await status('Looking back')
  assert.equal(await page.locator('#moves [aria-current]').getAttribute('data-san'), 'e5', 'cancelling goes back to the move')
  assert.deepEqual(await sans(page), ['e4', 'e5', 'Nf3', 'Nc6'])
  await page.click('#change')
  await shot(page, 'desktop-10-change')
  await drag(page, 'c7', 'c5')
  await page.waitForFunction(() => document.querySelectorAll('#moves button').length === 3)
  assert.deepEqual((await sans(page)).slice(0, 2), ['e4', 'c5'])
  await page.locator('#status[data-state=finished]').waitFor()
  const { frames } = await page.workers().at(-1).evaluate(() => globalThis.fakeLog)
  assert.ok(Math.abs(frames[0][0] - 2000) < 200, `goes on from the changed move, not from ${frames[0][0]}`)

  // the last move can be changed too
  await page.locator('#moves button').last().click()
  await status('Looking back')
  await page.click('#change')
  await page.click('#notice .quiet')
  await page.click('#last')
  await page.locator('#status[data-state=finished]').waitFor()

  // the times of the moves before the change are kept, and going on without changes asks first
  await page.click('#moves [data-san=e4]')
  await second(1)
  await page.click('#go-on')
  await page.click('#confirm-cancel')
  await dialogClosed(page)
  assert.equal((await sans(page)).length, 3)
  // just before the next move, when a hand could be over the board, it goes on from the last move kept
  await seek(0.24)
  await second(1.92)
  await page.click('#go-on')
  await page.click('#confirm-ok')
  await page.waitForFunction(() => document.querySelectorAll('#moves button').length === 2)
  const [[first]] = await page.workers().at(-1).evaluate(() => globalThis.fakeLog.frames)
  assert.ok(Math.abs(first - 1000) < 200, `goes on from the last move kept, not from ${first}`)

  // leaving while looking back does not leave the saved game stuck there
  await page.click('#moves [data-san=e4]')
  await page.click('#go-home')
  await page.click('#open-saved')
  await page.click('#undo')
  await page.waitForFunction(() => document.querySelectorAll('#moves button').length === 1)
  await addMove(page, 'e5')
  await waitMoves(page, ['e4', 'e5'])
  await page.context().close()
}

// Changing the move just found goes on where the video was, with the same detector.
async function changeLast() {
  const page = await open({ width: 1280, height: 800 }, '?corners=' + CORNERS.flat())
  await page.setInputFiles('#video-file', clip)
  await page.locator('#notice[data-type=ambiguous]').waitFor()
  await page.click('#moves [data-san=Nf3]')
  await page.locator('#status', { hasText: 'Looking back' }).waitFor()
  await page.click('#change')
  await drag(page, 'b1', 'c3')
  await waitMoves(page, ['e4', 'e5', 'Nc3'])
  await page.locator('#status[data-state=finished]').waitFor()
  assert.deepEqual(await sans(page), ['e4', 'e5', 'Nc3'])
  assert.equal(page.workersStarted, 1, 'no new detector')
  const { frames } = await page.workers()[0].evaluate(() => globalThis.fakeLog)
  assert.ok(frames.every(([t], i) => !i || t > frames[i - 1][0]), 'no picture is analyzed twice')
  await page.context().close()
}

// The detector missed some moves: the list says so and the game goes on from the position after them.
async function missedMoves() {
  const page = await open({ width: 1280, height: 800 }, '?corners=' + CORNERS.flat())
  await page.setInputFiles('#video-file', gap)
  await page.locator('#status[data-state=finished]').waitFor()
  assert.deepEqual(await page.locator('#moves button').allTextContents(), ['e4', 'e5', 'Some moves were missed', 'Nf6', 'd3'])
  assert.deepEqual(await page.locator('#moves li').evaluateAll(rows => rows.map(r => r.dataset.number)), ['1', undefined, '4', '5'])
  const [row, list] = await Promise.all(['#moves .gap button', '#moves'].map(s => page.locator(s).evaluate(el => el.clientWidth)))
  assert.ok(list - row < 20, `the gap takes the whole row: ${row} of ${list}`)

  await page.click('#moves .gap button')
  await page.locator('#position', { hasText: 'Missed moves' }).waitFor()
  await page.locator('#game [data-square=c4] [data-piece=wb]').waitFor()
  assert.equal(await page.locator('#game g.last').count(), 0)
  assert.ok(await page.locator('#change').isDisabled(), 'a gap is not a move')
  await shot(page, 'desktop-12-gap')

  // a new detector gets the gap too
  await page.click('#moves [data-san=Nf6]')
  await page.locator('#position', { hasText: 'Move 4, Black' }).waitFor()
  await page.click('#change')
  await drag(page, 'd7', 'd6')
  await page.waitForFunction(() => document.querySelectorAll('#moves button').length === 5 && document.querySelector('#moves [data-san=d6]'))
  assert.equal(page.workersStarted, 2)
  await page.locator('#status[data-state=finished]').waitFor()

  await page.click('#go-home')
  await page.reload()
  await page.locator('#saved', { hasText: '5 moves' }).waitFor()
  await page.click('#open-saved')
  await page.click('#save')
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#download')])
  assert.equal(readFileSync(await file.path(), 'utf8').match(/^\[White /gm).length, 2, 'one PGN game on each side of the gap')
  await dialogClosed(page)
  for (const left of [4, 3, 2]) {
    await page.click('#undo')
    await page.waitForFunction(n => document.querySelectorAll('#moves button').length === n, left)
  }
  await addMove(page, 'Nf3')
  await waitMoves(page, ['e4', 'e5', 'Nf3'])
  await page.context().close()
}

// Undoing a move the video left behind goes back to its moment, so that the moves after it are not lost.
async function undoLate() {
  const page = await open({ width: 1280, height: 800 }, '?corners=' + CORNERS.flat())
  await page.setInputFiles('#video-file', clip)
  await page.click('#notice [data-san=Nc6]')
  await page.locator('#status[data-state=finished]').waitFor()
  await page.click('#undo')
  await page.locator('#status', { hasText: 'Looking back' }).waitFor()
  await waitMoves(page, ['e4', 'e5', 'Nf3'])
  await page.waitForFunction(() => Math.abs(document.querySelector('#video').currentTime - 4) < 0.3)
  await addMove(page, 'Nf6')
  await page.waitForFunction(() => document.querySelectorAll('#moves button').length === 5)
  assert.equal((await sans(page))[3], 'Nf6')
  const [[first]] = await page.workers().at(-1).evaluate(() => globalThis.fakeLog.frames)
  assert.ok(Math.abs(first - 4000) < 200, `goes on from the undone move, not from ${first}`)
  await page.context().close()
}

// Hands over the board are normal: only a long time without seeing it is told, and it goes away by itself.
async function hiddenBoard() {
  const page = await open({ width: 1280, height: 800 }, '?corners=' + CORNERS.flat())
  await page.setInputFiles('#video-file', covered)
  await page.evaluate(() => {
    const status = document.querySelector('#status'), seen = globalThis.seen = []
    new MutationObserver(() => seen.push([status.dataset.state, status.textContent, document.querySelector('#video').currentTime])).observe(status, { attributes: true, childList: true, characterData: true, subtree: true })
  })
  await setSpeed(page, '3')
  await page.click('#notice [data-san=Nc6]')
  await page.locator('#status[data-state=hidden]', { hasText: 'Cannot see the board' }).waitFor()
  await shot(page, 'desktop-11-hidden')
  await page.locator('#status[data-state=stable]').waitFor()
  await page.locator('#status[data-state=finished]').waitFor()
  const seen = await page.evaluate(() => globalThis.seen)
  const time = seen.find(([state]) => state === 'hidden')[2]
  assert.ok(time > 17.5 && time < 20.5, `told at second ${time}`)
  assert.ok(!seen.some(([, text]) => /hand/i.test(text)))
  await page.context().close()
}

// A video waits while a move is made by hand.
async function addingWaits() {
  const page = await open({ width: 1280, height: 800 }, '?corners=' + CORNERS.flat())
  await page.setInputFiles('#video-file', clip)
  await page.locator('#moves [data-san=e4]').waitFor()
  await page.click('#open-add')
  await page.locator('#status', { hasText: 'Waiting for your move' }).waitFor()
  await page.waitForTimeout(1500)
  assert.deepEqual(await sans(page), ['e4'], 'the video waits while a move is made')
  await page.focus('[data-square=c7]')
  await page.keyboard.press('Enter')
  await page.focus('[data-square=c5]')
  await page.keyboard.press('Enter')
  await waitMoves(page, ['e4', 'c5'])
  assert.equal(await page.locator('#error').count(), 0)
  await page.context().close()
}

// The permission question stays unanswered: opening the camera can be cancelled, and a late answer changes nothing.
async function cameraWaits() {
  const page = await open({ width: 390, height: 844 })
  const saved = await seed(page, 'd4 d5 c4 e6')
  await page.evaluate(() => {
    const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = options => new Promise(resolve => { globalThis.allow = () => resolve(ask(options)) })
  })
  await page.click('#resume-camera')
  await page.click('#cancel-opening')
  await page.locator('#use-camera:enabled').waitFor()
  await page.click('#resume-camera')
  await page.click('#open-saved')
  await page.evaluate(() => globalThis.allow())
  await page.waitForTimeout(500)
  assert.equal(await page.locator('.app').getAttribute('data-screen'), 'game')

  // A new game without moves gives the saved one back.
  await page.click('#go-home')
  await page.click('#use-camera')
  await page.click('#confirm-ok')
  await page.evaluate(() => globalThis.allow())
  await page.click('#place-corners')
  await page.click('#start')
  await page.click('#pause')
  await page.click('#go-home')
  await page.click('#open-saved')
  assert.deepEqual(await sans(page), saved)
  await page.context().close()
}

async function keyboardFocus() {
  const page = await open({ width: 1280, height: 800 })
  const focused = () => page.evaluate(() => document.activeElement.id || document.activeElement.tagName)
  await page.focus('#video-file')
  await page.setInputFiles('#video-file', clip)
  await page.locator('[data-screen=calibrate]').waitFor()
  assert.equal(await focused(), 'MAIN', 'focus after opening a video')
  await page.focus('#place-corners')
  await page.keyboard.press('Enter')
  await page.focus('#start')
  await page.keyboard.press('Enter')
  await page.locator('[data-screen=game]').waitFor()
  assert.equal(await focused(), 'MAIN', 'focus after Start')
  await page.locator('#moves [data-san=e4]').waitFor()
  await page.click('#pause')
  for (let n = (await sans(page)).length; n > 0; n--) {
    await page.focus('#undo')
    await page.keyboard.press('Enter')
    await page.waitForFunction(n => document.querySelectorAll('#moves button').length === n, n - 1)
  }
  await page.waitForTimeout(100)
  assert.equal(await focused(), 'game', 'focus after undoing the only move')
  await page.context().close()
}

// Finger drag on a short screen: the page could scroll and drop the corner.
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
  assert.equal(await page.evaluate(() => scrollY), scroll, 'the page scrolled while dragging')
  assert.ok(Math.abs(to.y - from.y - 80) < 3, `the corner moved ${to.y - from.y} px instead of 80`)
  await page.context().close()
}

// A piece follows the finger instead of scrolling the page.
async function fingerMove(size) {
  const page = await open(size)
  await seed(page, 'e4 e5')
  await page.click('#open-saved')
  const cdp = await page.context().newCDPSession(page)
  const middle = async square => {
    const b = await page.locator(`#game [data-square=${square}] > rect`).first().boundingBox()
    return [b.x + b.width / 2, b.y + b.height / 2]
  }
  const [x0, y0] = await middle('g1'), [x1, y1] = await middle('f3')
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  await touch('touchStart', [{ x: x0, y: y0 }])
  for (let i = 1; i <= 6; i++) await touch('touchMove', [{ x: x0 + (x1 - x0) * i / 6, y: y0 + (y1 - y0) * i / 6 }])
  await touch('touchEnd', [])
  await waitMoves(page, ['e4', 'e5', 'Nf3'])
  await page.context().close()
}

async function cornersFromUrl() {
  const page = await open({ width: 390, height: 844 }, '?corners=' + CORNERS.flat())
  await page.setInputFiles('#video-file', clip)
  await page.locator('[data-screen=game]').waitFor()
  await page.waitForFunction(() => document.querySelector('#progress').value > 0)
  assert.deepEqual(await page.workers()[0].evaluate(() => globalThis.fakeLog.corners), CORNERS)
  await page.locator('#moves [data-san=e4]').waitFor()
  await page.click('#go-home')
  await page.setInputFiles('#video-file', { name: 'x.mp4', mimeType: 'video/mp4', buffer: Buffer.from('nothing') })
  await page.click('#confirm-ok')
  await page.locator('#error', { hasText: 'cannot read' }).waitFor()
}

try {
  await Promise.all([
    wholeGame('phone', { width: 390, height: 844 }),
    wholeGame('desktop', { width: 1440, height: 900 }),
    cornersFromUrl(),
    touchDrag(),
    fingerMove({ width: 390, height: 844 }),
    fingerMove({ width: 844, height: 390 }),
    fitCorners(),
    badFiles(),
    busyCamera(),
    doubleClick(),
    keyboardFocus(),
    replaceSaved(),
    boardAndKeys(),
    lookBack(),
    undoLate(),
    changeLast(),
    missedMoves(),
    hiddenBoard(),
    addingWaits(),
    cameraWaits(),
    frozenVideo(),
    fastVideo(),
    slowVideo(),
    looksAgain(),
    looksAgainInVain(),
    onlyTells(),
    looksAgainAtTheEnd(),
    typesWhileLooking(),
    slowBrowser(),
  ])
  const sizes = [[844, 390], [667, 375], [390, 844], [390, 664], [360, 640], [820, 1180], [1024, 768], [1280, 800], [1366, 768], [1600, 792], [1920, 1080]]
  assert.deepEqual((await Promise.all(sizes.map(([width, height]) => layout({ width, height })))).flat(), [])
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  await server.close()
}
console.log('App OK. Screenshots in', out)
