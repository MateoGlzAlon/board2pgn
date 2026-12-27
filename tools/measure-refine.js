#!/usr/bin/env node
// Measures src/refine-corners.js on the first frames of the videos, with random marking errors (fixed seed).
// Usage: node tools/measure-refine.js [--cases 50] [--error 3] [--at 0.3] [--fixtures <dir>] [--samples <dir>] [name...]
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { refineCorners } from '../src/refine-corners.js'

const ROOT = path.resolve(import.meta.dirname, '..')
const WIDTH = 640
const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    cases: { type: 'string', default: '50' },
    error: { type: 'string', default: '3' }, // largest error of each corner, in % of the image width
    at: { type: 'string', default: '0.3' }, // second of the video
    fixtures: { type: 'string', default: '' },
    samples: { type: 'string' },
  },
})
const names = positionals.length ? positionals : ['real2', 'cam_example', 'knightvision_3s', 'synth_diag1', 'synth_diag2',
  'synth_vert1', 'synth_dura1', 'synth_practice1', 'synth_practice2', 'synth_practice3']
const main = path.dirname(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: ROOT, encoding: 'utf8' }).trim())
const samples = opt.samples ?? path.join(main, 'samples')
const N = Number(opt.cases)

const distance = (a, b) => a.reduce((sum, p, i) => sum + Math.hypot(p[0] - b[i][0], p[1] - b[i][1]), 0) / 4
const worst = (a, b) => Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1])))
const mean = list => list.reduce((a, b) => a + b, 0) / list.length
const f = x => x.toFixed(1)

console.log(`Errors in px at ${WIDTH} px wide. ${N} cases per video, each corner up to ${opt.error} % of the width off.`)
console.log('| Video | Before (mean) | After (mean) | After (worst corner) | Confident | Made worse | Exact corners move | Turned boards told | CPU ms (mean / max) |')
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- |')
for (const name of names) {
  const file = [opt.fixtures, path.join(ROOT, 'test/fixtures')].map(dir => path.join(dir, name + '.json')).find(existsSync)
  if (!file) { console.log(`| ${name} | no fixture; pass --fixtures |`); continue }
  const fixture = JSON.parse(readFileSync(file, 'utf8'))
  const scale = WIDTH / fixture.width, height = Math.round(fixture.height * scale)
  const frame = new Uint8ClampedArray(execFileSync('ffmpeg', ['-v', 'error', '-ss', opt.at, '-i', path.join(samples, fixture.video), '-frames:v', '1',
    '-vf', `scale=${WIDTH}:${height}`, '-pix_fmt', 'rgba', '-f', 'rawvideo', '-'], { maxBuffer: 1e8 }))
  const truth = fixture.corners.map(([x, y]) => [x * scale, y * height / fixture.height])

  let seed = 7
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const times = [], before = [], after = [], far = []
  let confident = 0, worse = 0, turned = 0
  for (let i = 0; i < N; i++) {
    const marked = truth.map(([x, y]) => {
      const a = random() * 2 * Math.PI, r = Math.sqrt(random()) * WIDTH * opt.error / 100
      return [x + Math.cos(a) * r, y + Math.sin(a) * r]
    })
    const start = process.cpuUsage()
    const result = refineCorners(frame, WIDTH, height, marked)
    const { user, system } = process.cpuUsage(start)
    times.push((user + system) / 1000)
    before.push(distance(marked, truth)); after.push(distance(result.corners, truth)); far.push(worst(result.corners, truth))
    confident += result.confident
    worse += after.at(-1) > before.at(-1)
    const k = i % 4 // marked k quarter turns off, the answer must be 360 - 90k
    if (refineCorners(frame, WIDTH, height, marked.map((_, j) => marked[(j + k) % 4])).flipped === (4 - k) % 4 * 90) turned++
  }
  const exact = refineCorners(frame, WIDTH, height, truth)
  console.log(`| ${name} | ${f(mean(before))} | ${f(mean(after))} | ${f(Math.max(...far))} | ${confident}/${N} | ${worse} | ${f(distance(exact.corners, truth))} | ${turned}/${N} | ${f(mean(times))} / ${f(Math.max(...times))} |`)
}
