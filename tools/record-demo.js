#!/usr/bin/env node
// Records the real app analyzing a video and writes an mp4 with captions. Fails if the recorded game does not match its PGN.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { samplesDir, compare, movesFromPgn } from './evaluate.js'

const ROOT = path.resolve(import.meta.dirname, '..')
const { values: o } = parseArgs({ options: {
  game: { type: 'string', default: 'synth_diag1' },
  app: { type: 'string', default: ROOT },
  fixtures: { type: 'string', default: path.join(ROOT, 'test/fixtures') },
  out: { type: 'string', default: path.join(ROOT, 'demo/demo.mp4') },
} })
if (o.game === 'real2') throw new Error('real2 has no license: it cannot be used in the demo')

const fx = JSON.parse(readFileSync(path.join(o.fixtures, `${o.game}.json`), 'utf8'))
const expected = movesFromPgn(readFileSync(path.join(o.fixtures, `${o.game}.pgn`), 'utf8')).map(m => m.san)
const video = path.join(samplesDir(), path.basename(fx.video))
const VIEW = { width: 1280, height: 880 }
const CORRECT_AT = 4 // plies before showing the correction
const FAST = 4 // speed of the stretches between the correction and the end of the video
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

  // Caption and pointer: the only things added to the app.
  await page.addInitScript(() => addEventListener('DOMContentLoaded', () => {
    const r = Object.assign(document.createElement('div'), { id: 'caption' })
    r.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9;padding:14px 24px;background:#10201af2;color:#fff;font:600 22px system-ui;text-align:center;white-space:pre-line;pointer-events:none'
    const p = document.createElement('div')
    p.style.cssText = 'position:fixed;left:-40px;top:0;z-index:10;width:22px;height:22px;margin:-11px;border-radius:50%;background:#f3c33ccc;border:2px solid #17251f;pointer-events:none'
    document.body.append(r, p)
    addEventListener('mousemove', e => { p.style.left = e.clientX + 'px'; p.style.top = e.clientY + 'px' }, true)
  }))
  const caption = async (text, ms = 0) => {
    await page.evaluate(t => { document.getElementById('caption').textContent = t }, text)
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

  await caption(`1. Open a video or use the camera${fx.synthetic ? ' (this video is synthetic)' : ''}`)
  await moveTo('label[for=video-file]')
  await page.waitForTimeout(1500)
  await page.setInputFiles('#video-file', video)
  await page.waitForSelector('[data-screen=calibrate]')

  await caption('2. Mark the four corners: a8, h8, h1, a1', 1000)
  const box = await page.locator('#overlay').boundingBox()
  for (const [x, y] of fx.corners) {
    await page.mouse.move(box.x + x * box.width / fx.width, box.y + y * box.height / fx.height, { steps: 20 })
    await page.waitForTimeout(250)
    await page.mouse.down()
    await page.mouse.up()
    await page.waitForTimeout(250)
  }
  await caption('The grid must line up with the squares', 2500)
  await press('#start')
  await page.waitForSelector('[data-screen=game]')
  await caption('3. Moves are recorded automatically')
  await moveTo('#pause')

  // Follows the video until the condition holds; if the app asks, picks the move given by the PGN.
  let doubts = 0
  let running = 'Moves are recorded automatically'
  const stretches = [] // [start, end] in seconds, played fast
  const now = () => (Date.now() - startedAt) / 1000
  const follow = async done => {
    const deadline = Date.now() + 300_000
    while (!(await done())) {
      if (Date.now() > deadline) throw new Error('the app is not advancing')
      if (await page.locator('#error:not([hidden])').count()) throw new Error(await page.locator('#error').innerText())
      if (await page.locator('#notice[data-type=ambiguous]:not([hidden])').count()) {
        doubts++
        stretches.at(-1)?.push(now()) // the doubt is shown at normal speed
        const option = `#notice [data-san="${expected[await plies()]}"]`
        if (!(await page.locator(option).count())) throw new Error('the doubt does not offer the correct move')
        await caption('When in doubt, the app asks', 2000)
        await press(option)
        await caption(running)
        if (stretches.length) stretches.push([now()])
        await moveTo('#pause')
      }
      await page.waitForTimeout(20)
    }
  }

  // Pauses right after a move: correcting with the hand over the board could miss the next one.
  await follow(async () => (await plies()) >= CORRECT_AT)
  await page.click('#pause')
  await caption('4. A mistake? Pause, undo the last move…', 2000)
  const last = await page.locator('#moves button').last().getAttribute('data-san')
  await press('#undo')
  await caption('…and add the right one by hand', 1500)
  await moveTo('#manual-move')
  await page.selectOption('#manual-move', last)
  await page.waitForTimeout(1000)
  await press('#add-move')
  await page.waitForTimeout(1200)
  await press('#pause')
  running = `The analysis picks up where it was (sped up ×${FAST})`
  await caption(running)
  stretches.push([now()])
  await follow(async () => (await page.getAttribute('#status', 'data-state')) === 'finished')
  stretches.at(-1).push(now())
  await caption('End of the video', 1500)

  await caption('5. Replay the game move by move')
  await press('#first')
  await page.waitForTimeout(700)
  await moveTo('#next')
  for (let i = 0; i < 8; i++) { await page.click('#next'); await page.waitForTimeout(600) }
  await press('#last')
  await page.waitForTimeout(1000)

  await caption('6. Download the PGN')
  await moveTo('#download')
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#download')])
  const pgn = readFileSync(await download.path(), 'utf8')
  await caption(`${download.suggestedFilename()}\n${pgn.split('\n\n').at(-1).trim()}`, 5000)

  const r = compare(expected, movesFromPgn(pgn).map(m => m.san))
  if (failures.length) throw new Error(`page errors: ${failures.join('; ')}`)
  if (!r.exact) throw new Error(`the demo PGN does not match: ${r.difference}`)

  console.log(`Exact PGN (${r.total} plies), ${doubts} doubts`)
  await context.close() // finishes writing the webm
  mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true })
  const saved = stretches.map(([a, b]) => `clip(T-${a},0,${b - a})*${1 - 1 / FAST}`).join('+')
  const timing = `setpts='(T-(${saved}))/TB'`
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', await page.video().path(), '-vf', timing, '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '25', '-movflags', '+faststart', o.out])
  console.log(o.out)
} finally {
  await browser?.close()
  await server.close()
  rmSync(tmp, { recursive: true, force: true })
}
