// node scripts/run.mjs <fixture.json> [--fps 8] [--width 640] [--from s] [--to s] [--shift s] [--jitter px] [-v]
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createDetector } from '../src/detector.js'
import { samplesDir } from '../tools/evaluate.js'
const args = process.argv.slice(2)
const opt = (k, d) => args.includes('--' + k) ? +args[args.indexOf('--' + k) + 1] : d
const fx = JSON.parse(readFileSync(args[0]))
const fps = opt('fps', 8), w = opt('width', 640), from = opt('from', 0) + opt('shift', 0), j = opt('jitter', 0), verbose = args.includes('-v')
const h = Math.round(fx.height * w / fx.width / 2) * 2
const corners = fx.corners.map(([x, y], i) => [x * w / fx.width + j * [1, -1, 1, 0][i], y * h / fx.height + j * [0, 1, 1, -1][i]])
const d = createDetector({ width: w, height: h, corners, debug: verbose ? ({ maps, ...o }) => {
  console.log(JSON.stringify(o, (k, v) => typeof v === 'number' ? +v.toFixed(3) : v))
  if (maps && args.includes('--map') && Math.abs(o.t / 1000 - opt('map')) < 0.1) dump(maps)
} : undefined })
// Image | cost against the reference, to see what confuses the detector
function dump({ gw, gh, raw, cSame, visible }) {
  const px = Buffer.alloc(gw * 2 * gh * 3)
  for (let p = 0; p < gw * gh; p++) {
    const o = ((p / gw | 0) * gw * 2 + p % gw) * 3
    for (let i = 0; i < 3; i++) { px[o + i] = Math.exp(raw[p * 3 + i]) - 24; px[o + gw * 3 + i] = visible[p] ? cSame[p] * 255 : i ? 0 : 120 }
  }
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'ppm', '-i', '-', '-frames:v', '1', '-vf', 'scale=iw*4:-1:flags=neighbor', process.env.MAP ?? 'map.png'], { input: Buffer.concat([Buffer.from(`P6\n${gw * 2} ${gh}\n255\n`), px]) })
}
const samples = process.env.SAMPLES ?? samplesDir()
const ff = spawn('ffmpeg', ['-v', 'error', '-ss', from, ...(args.includes('--to') ? ['-to', opt('to')] : []), '-i', `${samples}/${fx.video}`, '-vf', `fps=${fps},scale=${w}:${h}`, '-pix_fmt', 'rgba', '-f', 'rawvideo', '-'])
const size = w * h * 4
let buf = Buffer.alloc(0), i = 0, worst = 0, total = 0
for await (const chunk of ff.stdout) {
  buf = Buffer.concat([buf, chunk])
  while (buf.length >= size) {
    const t = Math.round((from + i++ / fps) * 1000), a = performance.now()
    const ev = d.push(new Uint8ClampedArray(buf.subarray(0, size)), t)
    const ms = performance.now() - a
    worst = Math.max(worst, ms); total += ms
    if (args.includes('--slow') && ms > opt('slow')) console.log(`  ${t} ms: push took ${ms.toFixed(0)} ms`)
    for (const e of ev) if (e.type !== 'state' || verbose) console.log((t / 1000).toFixed(2), JSON.stringify({ ...e, fen: undefined, t: undefined }))
    buf = buf.subarray(size)
  }
}
console.log(d.pgn().split('\n').at(-1), `| media ${(total / i).toFixed(1)} ms, peor ${worst.toFixed(0)} ms`)
