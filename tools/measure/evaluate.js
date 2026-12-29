#!/usr/bin/env node
// Runs whole videos through the detector and compares the moves with their PGN. It never corrects anything by hand.
import { execFileSync, fork, spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { Chess } from 'chess.js'
import * as ort from 'onnxruntime-web/wasm'
import { refineCorners } from '../../src/corners/refine-corners.js'
import { createDetector } from '../../src/model/detector.js'
import { markByFinger, randomFrom } from './finger.js'

const ROOT = path.resolve(import.meta.dirname, '../..')
const FIXTURES = path.join(ROOT, 'test/fixtures')
const WIDTH = 640, RATE = 8 // as in src/video/capture.js
const FINGER_ERROR = 0.03 // largest error of each corner, as a part of the image width
const PROCESSES = 4

const HELP = `Usage: node tools/measure/evaluate.js [options]
  --games <a,b>     only these (default: every game with a .pgn in test/fixtures and a video in samples/)
  --finger          mark the corners like a person: each one up to ${FINGER_ERROR * 100} % of the width off, then fitted to the first frame
  --seed <n>        other marks for --finger (default 1)
A full run without --finger updates docs/results.md.`

export const samplesDir = () => path.join(ROOT, 'samples') // not in git

export function movesFromPgn(pgn) {
  const c = new Chess()
  c.loadPgn(pgn)
  return c.history({ verbose: true }).map(m => ({ san: m.san, uci: m.from + m.to }))
}

// start: right moves in a row from the first one. found: moves of the game that are in the list, in order. extra: the rest of the list.
export function compare(expected, detected) {
  let start = 0
  while (start < expected.length && expected[start] === detected[start]) start++
  let row = Array(expected.length + 1).fill(0) // longest common subsequence
  for (const move of detected) row = row.reduce((next, up, j) => [...next, j ? move === expected[j - 1] ? row[j - 1] + 1 : Math.max(up, next[j - 1]) : 0], [])
  const found = row.at(-1), extra = detected.length - found
  return { total: expected.length, start, found, extra, exact: found === expected.length && !extra }
}

async function evaluate({ name, finger }) {
  const fixture = JSON.parse(readFileSync(path.join(FIXTURES, name + '.json'), 'utf8'))
  const height = Math.round(fixture.height * WIDTH / fixture.width), bytes = WIDTH * height * 4
  let corners = fixture.corners.map(([x, y]) => [x * WIDTH / fixture.width, y * height / fixture.height])
  ort.env.wasm.numThreads = 1
  const session = await ort.InferenceSession.create(new Uint8Array(readFileSync(path.join(ROOT, 'src/model/squares.onnx'))))
  const run = async (board, lean) => (await session.run({ board: new ort.Tensor('float32', board, [1, 3, 288, 288]), lean: new ort.Tensor('float32', lean, [1, 2, 12, 12]) })).squares.data

  const ffmpeg = spawn('ffmpeg', ['-v', 'error', '-i', path.join(samplesDir(), path.basename(fixture.video)), '-an', '-vf', `fps=${RATE},scale=${WIDTH}:${height}`,
    '-pix_fmt', 'rgba', '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'inherit'] })
  const closed = new Promise((ok, fail) => { ffmpeg.on('error', fail); ffmpeg.on('close', ok) })
  const frame = new Uint8ClampedArray(bytes)
  let detector, filled = 0, frames = 0
  for await (const chunk of ffmpeg.stdout) for (let i = 0; i < chunk.length;) {
    const n = Math.min(bytes - filled, chunk.length - i)
    frame.set(chunk.subarray(i, i + n), filled)
    filled += n; i += n
    if (filled < bytes) continue
    filled = 0
    if (!detector) {
      if (finger) corners = refineCorners(frame, WIDTH, height, markByFinger(corners, WIDTH * FINGER_ERROR, randomFrom(finger * 7919))).corners
      detector = await createDetector({ width: WIDTH, height, corners, run })
    }
    await detector.push(frame, frames++ * 1000 / RATE)
  }
  if (await closed || !frames || filled) throw new Error(`${name}: ffmpeg could not read the whole video`)
  const expected = movesFromPgn(readFileSync(path.join(FIXTURES, name + '.pgn'), 'utf8'))
  return { view: fixture.view, synthetic: fixture.synthetic, ...compare(expected.map(m => m.san), detector.history().map(m => m.san)) }
}

const inProcess = task => new Promise((ok, fail) => {
  const child = fork(fileURLToPath(import.meta.url), ['--child'])
  child.on('message', ok)
  child.on('close', code => fail(new Error(`${task.name} failed (${code})`))) // no effect after a result
  child.send(task)
})

function table(results) {
  const rows = Object.entries(results).map(([name, r]) => [name, r.view, r.synthetic ? 'synthetic' : 'real', `${r.found} of ${r.total}`, r.extra, r.start, r.exact ? 'yes' : 'no'])
  return [['Game', 'Camera', 'Video', 'Moves found', 'Extra moves', 'Right from the start', 'Exact'], Array(7).fill('---'), ...rows].map(r => `| ${r.join(' | ')} |`).join('\n')
}

async function main() {
  const { values: o } = parseArgs({ options: { games: { type: 'string' }, finger: { type: 'boolean' }, seed: { type: 'string', default: '1' }, help: { type: 'boolean' } } })
  if (o.help) return console.log(HELP)
  const all = readdirSync(FIXTURES).filter(f => f.endsWith('.pgn')).map(f => f.slice(0, -4))
  const names = o.games?.split(',') ?? all.filter(n => existsSync(path.join(samplesDir(), path.basename(JSON.parse(readFileSync(path.join(FIXTURES, n + '.json'))).video))))
  const results = Object.fromEntries(names.map(n => [n, null])), queue = [...names]
  await Promise.all(Array.from({ length: PROCESSES }, async () => {
    for (let name; (name = queue.shift());) results[name] = await inProcess({ name, finger: o.finger ? Number(o.seed) : 0 })
  }))
  console.log(table(results))
  if (!o.games && !o.finger) writeFileSync(path.join(ROOT, 'docs/results.md'), `# Results\n\nMade with \`node tools/measure/evaluate.js\`: each video goes through the detector at ${RATE} frames per second, with the corners marked precisely and without any help. A move is made by one player.\n\n${table(results)}\n`)
}

if (process.argv[2] === '--child') process.once('message', async task => process.send(await evaluate(task), () => process.exit()))
else if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
