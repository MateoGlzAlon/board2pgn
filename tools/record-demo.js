#!/usr/bin/env node
// Records the real app analyzing a video and writes an mp4 with captions. Fails if the recorded game does not match its PGN.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { RESERVED, samplesDir, compare, movesFromPgn } from './evaluate.js'
import { markByFinger, randomFrom } from './finger.js'

const ROOT = path.resolve(import.meta.dirname, '..')
const { values: o } = parseArgs({ options: {
  game: { type: 'string', default: 'synth_diag1' },
  second: { type: 'string', default: 'synth_vert1' }, // shown at the end, with the Fastest button
  app: { type: 'string', default: ROOT },
  fixtures: { type: 'string', default: path.join(ROOT, 'test/fixtures') },
  out: { type: 'string', default: path.join(ROOT, 'demo/demo.mp4') },
} })

function load(name) {
  if (name === 'real2') throw new Error('real2 has no license: it cannot be used in the demo')
  if (RESERVED.includes(name)) throw new Error(`${name} is reserved: it cannot be used in the demo`)
  const read = ext => readFileSync(path.join(o.fixtures, name + ext), 'utf8')
  const fx = JSON.parse(read('.json'))
  return { ...fx, expected: movesFromPgn(read('.pgn')), file: path.join(samplesDir(), path.basename(fx.video)) }
}
const first = load(o.game)
const second = load(o.second)
const VIEW = { width: 1600, height: 900 }
const STRIP = 108 // height kept under the app for the captions
const CORRECT_AT = 4 // plies before going back to change the third one
const FINGER_ERROR = 0.03 // the corners are marked this far off at most, as a part of the video width, to show the automatic fit
const MAX_SECONDS = 90
const tmp = mkdtempSync(path.join(tmpdir(), 'demo-'))

const server = await createServer({ root: path.resolve(o.app), cacheDir: path.join(tmp, 'vite'), server: { port: 0 }, logLevel: 'error' })
let browser
try {
  await server.listen()
  browser = await chromium.launch()
  const context = await browser.newContext({ viewport: VIEW, locale: 'en-US', recordVideo: { dir: tmp, size: VIEW } })
  const page = await context.newPage()
  const failures = []
  page.on('pageerror', e => failures.push(e.message))

  // The app runs in a frame. The caption, the pointer and the "Synthetic video" badge stay outside it, so nothing in the app covers them.
  const url = server.resolvedUrls.local[0]
  await page.route(url + 'demo-frame', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html><style>
    body { margin: 0; overflow: hidden; background: #10201a; color: #fff; font: 600 20px/1.3 system-ui }
    iframe { display: block; border: 0; width: 100%; height: calc(100vh - ${STRIP}px) }
    #caption { display: grid; place-content: center; height: ${STRIP}px; text-align: center; white-space: pre-line }
    #synthetic { position: fixed; left: 50%; top: 9px; transform: translateX(-50%); padding: 4px 18px; border-radius: 8px; background: #f3c33c; color: #17251f; font-weight: 700; pointer-events: none }
    #pointer { position: fixed; left: -40px; width: 22px; height: 22px; margin: -13px; border-radius: 50%; background: #f3c33ccc; border: 2px solid #17251f; pointer-events: none }
    [hidden] { display: none }
    </style><iframe name="app" src="/"></iframe><div id="caption"></div><div id="synthetic" hidden>Synthetic video</div><div id="pointer"></div>` }))
  await page.goto(url + 'demo-frame')
  const app = page.frame('app')
  await app.waitForSelector('#home')
  await page.evaluate(() => document.querySelector('iframe').contentWindow.addEventListener('mousemove', e => {
    Object.assign(document.getElementById('pointer').style, { left: e.clientX + 'px', top: e.clientY + 'px' })
  }, true))
  const caption = async (text, ms = 0) => {
    const fits = await page.evaluate(t => {
      const bar = document.getElementById('caption')
      bar.textContent = t
      return bar.scrollHeight <= bar.clientHeight
    }, text)
    if (!fits) failures.push(`the caption "${text.split('\n')[0]}" does not fit`)
    await page.waitForTimeout(ms)
  }
  const moveTo = async sel => {
    const l = app.locator(sel)
    await l.scrollIntoViewIfNeeded()
    const b = await l.boundingBox()
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 20 })
  }
  const press = async sel => { await moveTo(sel); await page.waitForTimeout(250); await app.click(sel) }
  const plies = () => app.locator('#moves button').count()

  await caption('digichess: film a real board, get the game as PGN', 2200)

  const choose = async (game, replaces) => {
    await app.setInputFiles('#video-file', game.file)
    if (replaces) await press('#confirm-ok') // the new game replaces the saved one
    await app.waitForSelector('[data-screen=calibrate]')
    await page.evaluate(on => { document.getElementById('synthetic').hidden = !on }, game.synthetic)
  }
  const random = randomFrom(12345)
  const markCorners = async (game, pause) => {
    const box = await app.locator('#overlay').boundingBox()
    const marks = markByFinger(game.corners, game.width * FINGER_ERROR, random)
    for (const [x, y] of [3, 1, 0, 2].map(i => marks[i])) { // any order works
      await page.mouse.move(box.x + x * box.width / game.width, box.y + y * box.height / game.height, { steps: 20 })
      await page.waitForTimeout(pause)
      await page.mouse.down()
      await page.mouse.up()
      await page.waitForTimeout(pause)
    }
  }
  const finished = async () => (await app.getAttribute('#status', 'data-state')) === 'finished'

  await caption('1. Open a video or use the camera')
  await moveTo('label[for=video-file]')
  await page.waitForTimeout(1000)
  await choose(first)
  await caption('2. Tap the four corners, in any order. Close is enough', 1000)
  await markCorners(first, 250)
  await caption('The grid fits itself and finds the White side', 2000)
  await press('#start')
  await app.waitForSelector('[data-screen=game]')
  await caption('3. Moves are recorded automatically')
  await moveTo('#pause')

  // Follows the video until the condition holds; if the app asks, picks the move given by the PGN.
  let doubts = 0
  let { expected } = first
  let running = 'Moves are recorded automatically'
  const follow = async done => {
    const deadline = Date.now() + 300_000
    while (!(await done())) {
      if (Date.now() > deadline) throw new Error('the app is not advancing')
      if (await app.locator('#error:not([hidden])').count()) throw new Error(await app.locator('#error').innerText())
      if (await app.locator('#notice[data-type=ambiguous]:not([hidden])').count()) {
        doubts++
        const option = `#notice [data-san="${expected[await plies()].san}"]`
        if (!(await app.locator(option).count())) throw new Error('the doubt does not offer the correct move')
        await caption('When in doubt, the app asks', 2000)
        await press(option)
        await caption(running)
        await moveTo('#pause')
      }
      await page.waitForTimeout(20)
    }
  }

  // Goes back to the third ply, tries an illegal move, and then makes the one in the PGN.
  const hasMoves = k => app.waitForFunction(k => document.querySelectorAll('#moves button').length === k, k)
  const squareAt = async square => {
    const b = await app.locator(`[data-square=${square}]`).boundingBox()
    return [b.x + b.width / 2, b.y + b.height / 2]
  }
  const drag = async (from, to) => {
    await page.mouse.move(...from, { steps: 20 })
    await page.waitForTimeout(250)
    await page.mouse.down()
    await page.mouse.move(...to, { steps: 30 })
    await page.waitForTimeout(250)
    await page.mouse.up()
  }
  await follow(async () => (await plies()) >= CORRECT_AT)
  await caption('4. A wrong move? Drag the line to go back in the video')
  const back = CORRECT_AT - 1
  const line = await app.locator('#progress').evaluate((e, i) => {
    const { t } = JSON.parse(localStorage.getItem('digichess')).moves[i]
    return { now: +e.value, then: (t / 1000 + 0.5) / document.getElementById('video').duration }
  }, back - 1)
  const bar = await app.locator('#progress').boundingBox()
  const THUMB = 16 // the middle of the thumb stops half its width before each end
  const onLine = value => [bar.x + THUMB / 2 + value * (bar.width - THUMB), bar.y + bar.height / 2]
  await drag(onLine(line.now), onLine(line.then))
  await app.waitForSelector('#change:enabled')
  const current = await app.getAttribute('#moves [aria-current]', 'data-san')
  if (current !== expected[back - 1].san) throw new Error(`going back shows ${current}, not ${expected[back - 1].san}`)
  await page.waitForTimeout(1000)
  await caption('Press Change and move the piece. Illegal moves are not accepted')
  await press('#change')
  const { uci } = expected[back - 1]
  const from = await squareAt(uci.slice(0, 2))
  await drag(from, await squareAt(uci[0] + uci[3])) // straight ahead: illegal for the knight
  await app.waitForSelector('#notice[data-type=illegal]')
  await page.waitForTimeout(2000)
  await caption('With the right move, the video goes on from there')
  await drag(from, await squareAt(uci.slice(2)))
  await hasMoves(back)
  await page.waitForTimeout(1000)
  running = '5. Choose the speed, from 1× to 8×'
  await caption(running)
  await moveTo('#speed')
  await page.waitForTimeout(300)
  await moveTo('#moves-title') // so that the pointer does not cover the speed
  for (const speed of ['2', '3', '4']) { await app.selectOption('#speed', speed); await page.waitForTimeout(350) } // the open list is not recorded
  await follow(finished)
  await caption('End of the video', 800)

  await caption('6. Save the game as PGN')
  await press('#save')
  await caption('Add the names and the result if you want', 1000)
  await moveTo('#download')
  const [download] = await Promise.all([page.waitForEvent('download'), app.click('#download')])
  const pgn = readFileSync(await download.path(), 'utf8')
  await caption(`${download.suggestedFilename()}\n${pgn.split('\n\n').at(-1).trim()}`, 3000)

  const check = (name, game, moves) => {
    const r = compare(game.expected.map(m => m.san), moves)
    if (!r.exact) throw new Error(`${name} does not match its PGN: ${r.difference}`)
    console.log(`${name}: exact (${r.total} plies)`)
  }
  check(o.game, first, movesFromPgn(pgn).map(m => m.san))

  expected = second.expected
  running = 'Another angle, with the camera above the board'
  await press('#go-home')
  await caption(running)
  await choose(second, true)
  await markCorners(second, 50)
  await press('#start')
  await app.waitForSelector('[data-screen=game]')
  running = '“Fastest” analyzes a video as fast as the computer can'
  await caption(running)
  if ((await app.getAttribute('#fastest', 'aria-pressed')) !== 'true') await press('#fastest')
  await moveTo('#moves-title')
  const fastFrom = Date.now()
  await follow(finished)
  console.log(`Fastest took ${(Date.now() - fastFrom) / 1000} s`)
  await caption('digichess: from your board to PGN', 1500)
  check(o.second, second, await app.locator('#moves button').evaluateAll(l => l.map(b => b.dataset.san)))
  if (failures.length) throw new Error(failures.join('; '))
  console.log(`${doubts} doubts`)

  await context.close() // finishes writing the webm
  const mp4 = path.join(tmp, 'demo.mp4') // copied only if everything is right, to keep the previous one
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', await page.video().path(), '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '25', '-movflags', '+faststart', mp4])
  const seconds = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp4], { encoding: 'utf8' }))
  if (seconds > MAX_SECONDS) throw new Error(`the video lasts ${seconds} s: the limit is ${MAX_SECONDS}`)
  mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true })
  copyFileSync(mp4, o.out)
  console.log(`${o.out} (${seconds} s)`)
} finally {
  await browser?.close()
  await server.close()
  rmSync(tmp, { recursive: true, force: true })
}
