#!/usr/bin/env node
// Runs each video through the detector and compares the result with its PGN. Never calls play() or undo().
import { execFileSync, fork, spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { Chess } from 'chess.js'
import { refineCorners } from '../src/refine-corners.js'
import { markByFinger, randomFrom } from './finger.js'

const ROOT = path.resolve(import.meta.dirname, '..')
const OFFICIAL = {
  real2: ['vertical', false],
  synth_vert1: ['vertical', true],
  synth_diag1: ['diagonal', true],
  synth_diag2: ['diagonal', true],
  synth_diag3: ['diagonal', true],
}
const CHECKS = ['cam_example', 'knightvision_3s']
const PRACTICE = ['synth_practice1', 'synth_practice2', 'synth_practice3', 'synth_diag4']
const STRESS = ['synth_dura1', 'synth_dura2', 'synth_dura3'] // reported, but never change the exit code
export const RESERVED = ['synth_diag3', 'synth_diag4', 'synth_dura3']
const WIDTH = 640
const MARKS = 3 // times each game is marked with --finger
const FINGER_ERROR = 0.03 // largest error of each corner, as a part of the image width
const MAX_PROCESSES = 4
const TIMEOUT_MS = 15 * 60 * 1000

const HELP = `Usage: node tools/evaluate.js [options]
  --detector <path>   detector to test (default src/detector.js)
  --games <a,b>       only these (default: official games, separate checks and stress tests);
                      any other name with a .json and a .pgn goes in the separate table
  --fixtures <dir>    another fixtures folder, searched before test/fixtures
  --samples <dir>     video folder (default: samples/ in the main checkout)
  --fps <n>           frames per second given to the detector (default 8)
  --reserved          also run ${RESERVED.join(', ')}
  --finger            mark the corners like a person: each one up to ${FINGER_ERROR * 100} % of the width off, then
                      fitted to the first frame as the app does. Every game is run with
                      ${MARKS} different marks and the worst one is reported
  --seed <n>          random seed for --finger (default 1)
  --out <file>        where to save the tables, with every detail
Without --out, only a full run with src/detector.js and without --finger updates docs/results.md,
and that file leaves out the details of the reserved games.`

// samples/ is not in git: it only exists in the main checkout, not in the worktrees.
export function samplesDir() {
  return path.join(execFileSync('git', ['-C', ROOT, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim(), '../samples')
}

export function movesFromPgn(pgn) {
  const c = new Chess()
  if (pgn.trim()) c.loadPgn(pgn)
  return c.history({ verbose: true }).map(m => ({ san: m.san, uci: m.from + m.to }))
}

export function movesFromTxt(txt) {
  return txt.split('\n').filter(l => l.trim() && !l.startsWith('#')).map(l => l.trim().split(/\s+/)[1])
}

export function compare(expected, detected) {
  let n = 0
  while (n < expected.length && n < detected.length && expected[n] === detected[n]) n++
  const exact = n === expected.length && n === detected.length
  const turn = `${Math.floor(n / 2) + 1}${n % 2 ? '...' : '.'}`
  return {
    correct: n,
    total: expected.length,
    exact,
    difference: exact ? '-' : `${turn} expected ${expected[n] ?? '(end)'}, detected ${detected[n] ?? '(nothing)'}`,
  }
}

// Illegal game: the detector must warn, and everything it records must have happened on the board.
export function judgeIllegal(physical, detected, warnings) {
  const left = [...physical]
  const invented = detected.filter(m => {
    const i = left.indexOf(m)
    if (i >= 0) left.splice(i, 1)
    return i < 0
  })
  return { invented, ok: warnings > 0 && invented.length === 0 }
}

function find(name, dirs) {
  for (const d of dirs) if (existsSync(path.join(d, name))) return path.join(d, name)
}

async function evaluate({ name, detector, dirs, samples, fps, seed, mark }) {
  const answer = name + (CHECKS.includes(name) ? '.txt' : '.pgn')
  const files = [name + '.json', answer].map(f => find(f, dirs))
  const missing = [name + '.json', answer].filter((_, i) => !files[i])
  if (missing.length) return { status: 'MISSING', detail: missing.join(', ') }
  const fx = JSON.parse(readFileSync(files[0], 'utf8'))
  const video = path.resolve(samples, fx.video.replace(/^samples\//, ''))
  if (!existsSync(video)) return { status: 'MISSING', detail: `video ${fx.video}` }

  const height = Math.round((fx.height * WIDTH) / fx.width)
  const corners = fx.corners.map(([x, y]) => [(x * WIDTH) / fx.width, (y * height) / fx.height])
  const { createDetector } = await import(pathToFileURL(detector))
  const start = frame => {
    if (mark === undefined) return createDetector({ width: WIDTH, height, corners })
    const random = randomFrom([...`${name} ${seed}`].reduce((h, c) => (h * 31 + c.charCodeAt()) % 2147483647, 1))
    let marked
    for (let i = 0; i <= mark; i++) marked = markByFinger(corners, WIDTH * FINGER_ERROR, random)
    return createDetector({ width: WIDTH, height, corners: refineCorners(frame, WIDTH, height, marked).corners })
  }
  let d

  const ff = spawn('ffmpeg', ['-v', 'error', '-i', video, '-an', '-vf', `fps=${fps},scale=${WIDTH}:${height}`,
    '-pix_fmt', 'rgba', '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'pipe'] })
  let errors = ''
  ff.stderr.on('data', b => { errors += b })
  const closed = new Promise((ok, fail) => { ff.on('error', fail); ff.on('close', ok) })
  closed.catch(() => {}) // awaited below; avoids an unhandled rejection while reading

  const bytes = WIDTH * height * 4
  let frame = new Uint8ClampedArray(bytes)
  let filled = 0
  let frames = 0
  let doubts = 0
  let warnings = 0
  for await (const chunk of ff.stdout) {
    for (let i = 0; i < chunk.length;) {
      const n = Math.min(bytes - filled, chunk.length - i)
      frame.set(chunk.subarray(i, i + n), filled)
      filled += n
      i += n
      if (filled < bytes) continue
      d ??= start(frame)
      for (const e of d.push(frame, (frames * 1000) / fps) ?? []) {
        if (e.type === 'ambiguous') doubts++
        if (e.type === 'illegal') warnings++
      }
      frames++
      frame = new Uint8ClampedArray(bytes) // new copy: the detector may keep the previous one
      filled = 0
    }
  }
  const code = await closed
  if (code !== 0) throw new Error(`ffmpeg exited with ${code}: ${errors.trim()}`)
  if (!frames || filled) throw new Error(`incomplete video: ${frames} frames and ${filled} stray bytes`)

  const detected = d.history().map(m => m.gap ? { san: '(gap)', uci: '(gap)' } : { san: m.san, uci: m.from + m.to })
  const text = readFileSync(files[1], 'utf8')
  const base = { view: fx.view, synthetic: fx.synthetic, doubts, warnings }
  if (name === 'cam_example') {
    const { ok, invented } = judgeIllegal(movesFromTxt(text), detected.filter(m => m.uci !== '(gap)').map(m => m.uci), warnings) // a gap invents nothing
    return { ...base, status: ok ? 'OK' : 'FAIL', detail: `${detected.length} moves recorded, invented: ${invented.join(' ') || 'none'}` }
  }
  const r = name === 'knightvision_3s'
    ? compare(movesFromTxt(text), detected.map(m => m.uci))
    : compare(movesFromPgn(text).map(m => m.san), detected.map(m => m.san))
  const detail = `${r.correct}/${r.total} plies; difference: ${r.difference}`
  if (name === 'knightvision_3s') {
    return { ...base, status: r.correct > 0 && r.correct === detected.length ? 'OK' : 'FAIL', detail }
  }
  return { ...base, ...r, detail, status: r.exact ? 'EXACT' : 'FAIL' }
}

// The worst of several runs of the same game, with how many of them were right.
export function worstOf(runs) {
  const rank = r => ['EXACT', 'OK'].includes(r.status) ? 2 : r.status === 'FAIL' ? 1 : 0
  const [worst] = [...runs].sort((a, b) => rank(a) - rank(b) || (a.correct ?? 0) - (b.correct ?? 0))
  return { ...worst, marks: `${runs.filter(r => rank(r) === 2).length}/${runs.length}` }
}

function inProcess(task) {
  return new Promise(ok => {
    const child = fork(fileURLToPath(import.meta.url), ['--child'], { timeout: TIMEOUT_MS, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] })
    let r
    child.on('message', m => { r = m })
    child.on('error', e => ok({ status: 'ERROR', detail: e.message }))
    child.on('close', (c, s) => ok(r ?? { status: 'ERROR', detail: `the process ended without a result (${s ?? c})` }))
    child.send(task)
  })
}

const cell = s => String(s ?? '-').replace(/\s*\n\s*/g, ' ').replaceAll('|', '\\|')
const table = (head, rows) => [head, head.map(() => '---'), ...rows].map(r => `| ${r.map(cell).join(' | ')} |`).join('\n')

function report(res, { hide, finger }) {
  const marks = r => finger ? [r.marks] : []
  const marksHead = finger ? ['Marks right'] : []
  const get = n => hide && RESERVED.includes(n) && res[n].status !== 'RESERVED'
    ? { status: 'RESERVED', detail: 'run, result not published' } : res[n]
  const games = Object.keys(OFFICIAL).filter(n => res[n]).map(n => {
    const [view, synthetic] = OFFICIAL[n]
    const r = get(n)
    return [n, r.view ?? view, (r.synthetic ?? synthetic) ? 'synthetic' : 'real',
      r.total === undefined ? '-' : `${r.correct}/${r.total}`, r.difference ?? r.detail, r.doubts, r.warnings, ...marks(r), r.status]
  })
  const others = names => names.filter(n => res[n]).map(n => {
    const r = get(n)
    return [n, r.view, r.detail, r.doubts, r.warnings, ...marks(r), r.status]
  })
  const head = ['Video', 'View', 'Detail', 'Doubts', 'Illegal', ...marksHead, 'Result']
  const parts = finger ? [`Corners marked like a person would: up to ${FINGER_ERROR * 100} % of the width off, then fitted to the first frame. Each video was run with ${MARKS} different marks (seed ${finger}); the rows show the worst one.`] : []
  if (games.length) {
    parts.push(table(['Game', 'View', 'Type', 'Correct', 'First difference', 'Doubts', 'Illegal', ...marksHead, 'Result'], games))
    parts.push(`EXACT without help: ${games.filter(r => r.at(-1) === 'EXACT').length} of ${games.length}. "Correct" counts the plies that match in a row from the start.`)
  }
  const checks = others(Object.keys(res).filter(n => !(n in OFFICIAL) && !STRESS.includes(n)))
  if (checks.length) {
    parts.push('Separate checks (not counted as games):', table(head, checks))
    if (CHECKS.some(n => res[n])) parts.push('cam_example is not a legal game: OK if the detector warns at least once and invents no moves. knightvision_3s lasts 3.5 s: OK if at least 1 of its 2 plies is recorded and none is wrong.')
  }
  const stress = others(STRESS)
  if (stress.length) parts.push('Stress tests (reported only: they do not count and do not change the exit code):', table(head, stress))
  return parts.join('\n\n') + '\n'
}

async function main() {
  const { values: o } = parseArgs({ options: {
    detector: { type: 'string' }, games: { type: 'string' }, fixtures: { type: 'string' }, samples: { type: 'string' },
    fps: { type: 'string', default: '8' }, reserved: { type: 'boolean' }, finger: { type: 'boolean' }, seed: { type: 'string', default: '1' }, out: { type: 'string' }, help: { type: 'boolean' },
  } })
  if (o.help) return console.log(HELP)
  const fps = Number(o.fps)
  if (!(fps > 0)) throw new Error('--fps must be a number greater than 0')
  if (!Number.isInteger(Number(o.seed))) throw new Error('--seed must be a whole number')
  const finger = o.finger && o.seed
  const detector = path.resolve(o.detector ?? path.join(ROOT, 'src/detector.js'))
  if (!existsSync(detector)) throw new Error(`detector not found: ${detector}`)
  const samples = path.resolve(o.samples ?? samplesDir())
  const dirs = [...(o.fixtures ? [path.resolve(o.fixtures)] : []), path.join(ROOT, 'test/fixtures')]

  const res = {}
  const queue = (o.games?.split(',') ?? [...Object.keys(OFFICIAL), ...CHECKS, ...PRACTICE, ...STRESS]).filter(n => {
    if (!RESERVED.includes(n) || o.reserved) return true
    res[n] = { status: 'RESERVED', detail: 'not run' }
  })
  const tasks = queue.flatMap(name => finger ? Array.from({ length: MARKS }, (_, mark) => ({ name, seed: finger, mark })) : [{ name }])
  const runs = {}
  await Promise.all(Array.from({ length: MAX_PROCESSES }, async () => {
    for (let t; (t = tasks.shift());) {
      console.error(`… ${t.name}${finger ? `, mark ${t.mark + 1}` : ''}`)
      const r = await inProcess({ ...t, detector, dirs, samples, fps })
      ;(runs[t.name] ??= []).push(r)
    }
  }))
  for (const n of queue) res[n] = finger ? worstOf(runs[n]) : runs[n][0]

  console.log(report(res, { hide: false, finger }))
  const full = !o.games && !finger && detector === path.join(ROOT, 'src/detector.js')
  const target = o.out ?? (full ? path.join(ROOT, 'docs/results.md') : null)
  if (target) writeFileSync(target, `# Results\n\nGenerated with \`node tools/evaluate.js\` at ${fps} frames per second.\n\n${report(res, { hide: !o.out, finger })}`)
  if (Object.entries(res).some(([n, r]) => !STRESS.includes(n) && !['EXACT', 'OK', 'RESERVED'].includes(r.status))) process.exitCode = 1
}

if (process.argv[2] === '--child') {
  process.once('message', async task => {
    let r
    try { r = await evaluate(task) } catch (e) { r = { status: 'ERROR', detail: e?.message ?? String(e) } }
    process.send(r, () => process.exit())
  })
} else if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(e => { console.error(e.message); process.exitCode = 2 })
}
