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
  second: { type: 'string', default: 'synth_vert1' }, // shown sped up at the end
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
const VIEW = { width: 1600, height: 900 } // below 1500 px the moves go under the picture and the captions cover them
const CORRECT_AT = 4 // plies before showing the correction
const FAST = 4 // speed of the stretches between the correction and the end of the first video
const FASTER = 10 // speed of the second video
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
  const startedAt = Date.now()
  const failures = []
  page.on('pageerror', e => failures.push(e.message))

  // Caption, pointer and "Synthetic video" badge: the only things added to the app.
  await page.addInitScript(() => addEventListener('DOMContentLoaded', () => {
    const r = Object.assign(document.createElement('div'), { id: 'caption' })
    r.style.cssText = 'position:fixed;inset:auto 0 0;width:auto;margin:0;border:0;padding:14px 24px;background:#10201af2;color:#fff;font:600 22px system-ui;text-align:center;white-space:pre-line;pointer-events:none'
    const p = document.createElement('div')
    p.style.cssText = 'position:fixed;inset:0 auto auto -40px;padding:0;width:22px;height:22px;margin:-11px;border-radius:50%;background:#f3c33ccc;border:2px solid #17251f;pointer-events:none'
    const s = Object.assign(document.createElement('div'), { id: 'synthetic', textContent: 'Synthetic video', hidden: true })
    s.style.cssText = 'position:fixed;inset:9px auto auto 50%;margin:0;border:0;transform:translateX(-50%);padding:5px 18px;border-radius:8px;background:#f3c33c;color:#17251f;font:700 20px system-ui;pointer-events:none'
    // Popovers, raised after each modal dialog opens: otherwise the dialog would cover them.
    for (const e of [r, p, s]) { e.popover = 'manual'; document.body.append(e) }
    const raise = () => { for (const e of [r, p, s]) { e.hidePopover(); if (!e.hidden) e.showPopover() } }
    raise()
    const { showModal } = HTMLDialogElement.prototype
    HTMLDialogElement.prototype.showModal = function () { showModal.call(this); raise() }
    window.showSynthetic = on => { s.hidden = !on; raise() }
    addEventListener('mousemove', e => { p.style.left = e.clientX + 'px'; p.style.top = e.clientY + 'px' }, true)
  }))
  const caption = async (text, ms = 0) => {
    const covered = await page.evaluate(t => {
      const bar = document.getElementById('caption')
      bar.textContent = t
      const top = bar.getBoundingClientRect().top
      return [...document.querySelectorAll(':is(main, dialog) :is(button, label, select, input, p, #stage, #board, #moves)')]
        .filter(e => e.getBoundingClientRect().height && e.getBoundingClientRect().bottom > top).map(e => e.id || e.textContent.slice(0, 30))
    }, text)
    if (covered.length) failures.push(`the caption "${text.split('\n')[0]}" covers: ${covered.join(', ')}`)
    await page.waitForTimeout(ms)
  }
  const moveTo = async sel => {
    const l = page.locator(sel)
    await l.scrollIntoViewIfNeeded()
    const b = await l.boundingBox()
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 20 })
  }
  const press = async sel => { await moveTo(sel); await page.waitForTimeout(250); await page.click(sel) }
  const plies = () => page.locator('#moves button').count()

  await page.goto(server.resolvedUrls.local[0])
  await caption('digichess: film a real board, get the game as PGN', 3500)

  const choose = async (game, replaces) => {
    await page.setInputFiles('#video-file', game.file)
    if (replaces) await press('#confirm-ok') // the new game replaces the saved one
    await page.waitForSelector('[data-screen=calibrate]')
    await page.evaluate(on => window.showSynthetic(on), game.synthetic)
  }
  const random = randomFrom(12345)
  const markCorners = async (game, pause) => {
    const box = await page.locator('#overlay').boundingBox()
    const marks = markByFinger(game.corners, game.width * FINGER_ERROR, random)
    for (const [x, y] of [3, 1, 0, 2].map(i => marks[i])) { // any order works
      await page.mouse.move(box.x + x * box.width / game.width, box.y + y * box.height / game.height, { steps: 20 })
      await page.waitForTimeout(pause)
      await page.mouse.down()
      await page.mouse.up()
      await page.waitForTimeout(pause)
    }
  }
  const finished = async () => (await page.getAttribute('#status', 'data-state')) === 'finished'

  await caption('1. Open a video or use the camera')
  await moveTo('label[for=video-file]')
  await page.waitForTimeout(1500)
  await choose(first)
  await caption('2. Tap the four corners, in any order. Close is enough', 1500)
  await markCorners(first, 250)
  await caption('The grid fits itself and finds the White side', 3000)
  await press('#start')
  await page.waitForSelector('[data-screen=game]')
  await caption('3. Moves are recorded automatically')
  await moveTo('#pause')

  // Follows the video until the condition holds; if the app asks, picks the move given by the PGN.
  let doubts = 0
  let { expected } = first
  let speed = FAST
  let running = 'Moves are recorded automatically'
  const stretches = [] // [start, end, speed], in seconds of the recording
  const now = () => (Date.now() - startedAt) / 1000
  const follow = async done => {
    const deadline = Date.now() + 300_000
    while (!(await done())) {
      if (Date.now() > deadline) throw new Error('the app is not advancing')
      if (await page.locator('#error:not([hidden])').count()) throw new Error(await page.locator('#error').innerText())
      if (await page.locator('#notice[data-type=ambiguous]:not([hidden])').count()) {
        doubts++
        if (stretches.length) stretches.at(-1)[1] = now() // the doubt is shown at normal speed
        const option = `#notice [data-san="${expected[await plies()].san}"]`
        if (!(await page.locator(option).count())) throw new Error('the doubt does not offer the correct move')
        await caption('When in doubt, the app asks', 2000)
        await press(option)
        await caption(running)
        if (stretches.length) stretches.push([now(), null, speed])
        await moveTo('#pause')
      }
      await page.waitForTimeout(20)
    }
  }

  // Pauses right after a move: correcting with the hand over the board could miss the next one.
  await follow(async () => (await plies()) >= CORRECT_AT)
  await page.click('#pause')
  await caption('4. A mistake? Pause, undo the last move…', 2000)
  const n = await plies()
  const hasMoves = k => page.waitForFunction(k => document.querySelectorAll('#moves button').length === k, k)
  await press('#undo')
  await hasMoves(n - 1)
  await caption('…and make the right one on the digital board', 1500)
  const { uci } = expected[n - 1]
  await press(`[data-square=${uci.slice(0, 2)}]`)
  await page.waitForTimeout(700)
  await press(`[data-square=${uci.slice(2)}]`)
  await hasMoves(n)
  await page.waitForTimeout(1200)
  await press('#pause')
  running = `The analysis picks up where it was (sped up ×${FAST})`
  await caption(running)
  stretches.push([now(), null, speed])
  await follow(finished)
  stretches.at(-1)[1] = now()
  await caption('End of the video', 1500)

  await caption('5. Replay the game with the arrow keys')
  await press('#first')
  await page.waitForTimeout(700)
  for (let i = 0; i < 6; i++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(600) }
  await press('#last')
  await page.waitForTimeout(1000)

  await caption('6. Save the game as PGN')
  await press('#save')
  await caption('Add the names and the result if you want', 1500)
  await moveTo('#download')
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#download')])
  const pgn = readFileSync(await download.path(), 'utf8')
  await caption(`${download.suggestedFilename()}\n${pgn.split('\n\n').at(-1).trim()}`, 4000)

  const check = (name, game, moves) => {
    const r = compare(game.expected.map(m => m.san), moves)
    if (!r.exact) throw new Error(`${name} does not match its PGN: ${r.difference}`)
    console.log(`${name}: exact (${r.total} plies)`)
  }
  check(o.game, first, movesFromPgn(pgn).map(m => m.san))

  expected = second.expected
  speed = FASTER
  running = `Another angle: camera above the board (sped up ×${FASTER})`
  await press('#go-home')
  await caption(running, 1000)
  stretches.push([now(), null, speed])
  await choose(second, true)
  await markCorners(second, 400)
  await page.waitForTimeout(4000)
  await press('#start')
  await page.waitForSelector('[data-screen=game]')
  await caption(running)
  await moveTo('#pause')
  await follow(finished)
  stretches.at(-1)[1] = now()
  await caption('digichess: from your board to PGN', 2500)
  check(o.second, second, await page.locator('#moves button').evaluateAll(l => l.map(b => b.dataset.san)))
  if (failures.length) throw new Error(failures.join('; '))
  console.log(`${doubts} doubts`)

  await context.close() // finishes writing the webm
  const mp4 = path.join(tmp, 'demo.mp4') // copied only if everything is right, to keep the previous one
  const saved = stretches.map(([a, b, x]) => `clip(T-${a},0,${b - a})*${1 - 1 / x}`).join('+')
  const timing = `setpts='(T-(${saved}))/TB'`
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', await page.video().path(), '-vf', timing, '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '25', '-movflags', '+faststart', mp4])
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
