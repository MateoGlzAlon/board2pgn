#!/usr/bin/env node
// Makes the README pictures from the real app and a synthetic video: docs/images/corners.jpg, game.gif and room.jpg.
// Usage: node tools/docs/screenshots.js [folder]
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { signalling } from '../../test/app/signalling.js'
import { movesFromPgn, samplesDir } from '../measure/evaluate.js'

const ROOT = path.resolve(import.meta.dirname, '../..')
const GAME = 'synth_diag1' // synthetic: no license or privacy problems
const PLIES = 4
const size = { width: 1280, height: 720 }

const out = path.resolve(process.argv[2] ?? path.join(ROOT, 'docs/images'))
const fixture = ext => readFileSync(path.join(ROOT, 'test/fixtures', GAME + ext), 'utf8')
const { width, height, corners } = JSON.parse(fixture('.json'))
const expected = movesFromPgn(fixture('.pgn')).slice(0, PLIES).map(m => m.san)
const tmp = mkdtempSync(path.join(tmpdir(), 'screenshots-'))
const server = await createServer({ root: ROOT, cacheDir: path.join(tmp, 'vite'), server: { port: 0 }, logLevel: 'error' })
let browser
try {
  await server.listen()
  browser = await chromium.launch()
  const context = await browser.newContext({ viewport: size, locale: 'en-US', recordVideo: { dir: tmp, size } })
  const page = await context.newPage()
  const startedAt = Date.now()
  const now = () => (Date.now() - startedAt) / 1000
  await page.goto(server.resolvedUrls.local[0])
  await page.setInputFiles('#video-file', path.join(samplesDir(), `${GAME}.mp4`))
  await page.waitForSelector('[data-screen=calibrate]')
  const box = await page.locator('#overlay').boundingBox()
  for (const [x, y] of corners) await page.mouse.click(box.x + x * box.width / width, box.y + y * box.height / height)
  await page.waitForSelector('#start:enabled')
  await page.mouse.move(0, 0)
  await page.waitForTimeout(300)
  const picture = path.join(tmp, 'corners.jpg')
  await page.screenshot({ path: picture, quality: 85 })

  await page.click('#start')
  await page.fill('#speed', '2') // the README says so
  await page.press('#speed', 'Enter')
  await page.mouse.move(0, 0)
  await page.waitForSelector('[data-screen=game]')
  const from = now() + 1
  await page.waitForFunction(n => document.querySelectorAll('#moves button').length >= n, PLIES, { timeout: 90_000 })
  // Ends before the next move, which can come soon and change while the hand is still there
  const next = await page.waitForFunction(n => document.querySelectorAll('#moves button').length > n, PLIES, { timeout: 1500 }).catch(() => null)
  const to = now() - (next ? 0.4 : 0)
  const moves = await page.locator('#moves button').evaluateAll(l => l.map(b => b.dataset.san))
  if (moves.slice(0, PLIES).join() !== expected.join()) throw new Error(`expected ${expected}, recorded ${moves}`)
  await context.close() // finishes writing the webm

  // A room with two boards, as on a big screen. Its code cannot be used: nobody else finds this room.
  const service = signalling()
  const open = async hash => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' })
    await service.route(context)
    const page = await context.newPage()
    await page.goto(server.resolvedUrls.local[0] + hash)
    return page
  }
  const wall = await open('')
  await wall.click('#new-room')
  const room = await wall.evaluate(() => location.hash.slice(6))
  for (const [name, white, black, count] of [['synth_diag1', 'Ada', 'Grace', 18], ['synth_vert1', 'Alan', 'Edsger', 11]]) {
    const board = await open(`#join=${room}`)
    const text = movesFromPgn(readFileSync(path.join(ROOT, 'test/fixtures', name + '.pgn'), 'utf8')).slice(0, count).map(m => m.san).join(' ')
    await board.setInputFiles('#pgn-file', { name: 'game.pgn', mimeType: 'application/x-chess-pgn', buffer: Buffer.from(`[White "${white}"]\n[Black "${black}"]\n\n${text} *\n`) })
    await board.getByRole('button', { name: new RegExp(`^Open ${white}`) }).click()
    await board.click('#open-share')
    await board.click('#share-live')
    await board.waitForSelector('#share-state[data-state=live]')
  }
  await wall.waitForFunction(() => document.querySelectorAll('.card').length === 2)
  await wall.click('#big')
  await wall.waitForSelector('#room-head .qr')
  await wall.mouse.move(640, 60)
  await wall.waitForTimeout(500)
  await wall.screenshot({ path: path.join(tmp, 'room.jpg'), quality: 85 })

  // Without the noise of the video, still areas do not change and the GIF is 7 times lighter.
  const gif = path.join(tmp, 'game.gif')
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(from), '-to', String(to), '-i', await page.video().path(), '-filter_complex',
    `fps=6,scale=800:-1:flags=lanczos,hqdn3d=8:6:6:6,split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`, gif])
  mkdirSync(out, { recursive: true })
  for (const file of [picture, gif, path.join(tmp, 'room.jpg')]) copyFileSync(file, path.join(out, path.basename(file)))
  console.log(`corners.jpg, game.gif and room.jpg saved in ${out}`)
} finally {
  await browser?.close()
  await server.close()
  rmSync(tmp, { recursive: true, force: true })
}
