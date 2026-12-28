// Usage: node tools/synth/render.js <name> [--plies N] [--out file.mp4]
// Reads test/fixtures/<name>.pgn and configs.js; writes samples/<name>.mp4 and test/fixtures/<name>.json.
// With --out it is a trial run: samples and fixtures are not touched.
import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import { configs } from './configs.js'
import { makePlan } from './plan.js'

const here = dirname(fileURLToPath(import.meta.url))
const fixtures = resolve(here, '../../test/fixtures')
const { values: opt, positionals: [name] } = parseArgs({ allowPositionals: true, options: { plies: { type: 'string' }, out: { type: 'string' } } })
const cfg = configs[name]
if (!cfg) throw new Error(`Unknown name: ${name}. Available: ${Object.keys(configs).join(', ')}`)
if (opt.plies && !opt.out) throw new Error('--plies needs --out')

// samples/ is in the root of the main repository, also when run from a worktree.
const gitDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: here, encoding: 'utf8' }).trim()
const out = opt.out ? resolve(opt.out) : join(dirname(gitDir), 'samples', `${name}.mp4`)
const tmp = out.replace(/\.mp4$/, '.part.mp4')
const FPS = 15
const plan = makePlan(readFileSync(join(fixtures, `${name}.pgn`), 'utf8'), cfg, opt.plies ? Number(opt.plies) : undefined)

const three = dirname(dirname(fileURLToPath(import.meta.resolve('three'))))
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu'] })
try {
  const page = await browser.newPage()
  page.on('pageerror', e => console.error(e))
  page.on('console', m => m.type() === 'error' && console.error(m.text()))
  await page.route('http://synth.local/**', route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/') return route.fulfill({ contentType: 'text/html', body: `<script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script><script type="module" src="/page.js"></script>` })
    const file = path.startsWith('/three/') ? join(three, path.slice(7)) : join(here, path)
    return route.fulfill({ path: file, contentType: 'text/javascript' })
  })
  await page.goto('http://synth.local/')
  await page.waitForFunction(() => window.setup, null, { timeout: 8000 })
  const { corners, bump } = await page.evaluate(([c, p]) => window.setup(c, p), [cfg, plan])

  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', FPS, '-i', '-',
    '-vf', `gblur=sigma=0.6,noise=c0s=${cfg.noise}:c1s=${cfg.noise >> 1}:c2s=${cfg.noise >> 1}:allf=t,format=yuv420p`,
    '-c:v', 'libx264', '-crf', cfg.crf, '-preset', 'medium', '-movflags', '+faststart', tmp].map(String), { stdio: ['pipe', 'inherit', 'inherit'] })
  const closed = once(ff, 'close')
  const total = Math.ceil(plan.duration * FPS)
  for (let i = 0; i < total; i++) {
    const jpg = Buffer.from(await page.evaluate(([i, f]) => window.renderFrame(i, f), [i, FPS]), 'base64')
    if (!ff.stdin.write(jpg)) await once(ff.stdin, 'drain')
    if (i % 200 === 0) console.log(`${name}: ${i}/${total}`)
  }
  ff.stdin.end()
  const [code] = await closed
  if (code) throw new Error(`ffmpeg exited with code ${code}`)
  renameSync(tmp, out)

  const round = v => Math.round(v * 100) / 100
  const meta = {
    video: `${name}.mp4`, width: 1280, height: 720, corners, view: cfg.view, synthetic: true,
    moves: plan.steps.map(s => ({ san: s.san, start: round(s.start), end: round(s.end) })),
    // Hard videos only. bump: corners after the camera knock; none of the corners include the vibration.
    ...(cfg.hard && { bump, feints: plan.feints.map(f => ({ start: round(f.start), end: round(f.end) })) }),
  }
  writeFileSync(opt.out ? out.replace(/\.mp4$/, '.json') : join(fixtures, `${name}.json`), JSON.stringify(meta, null, 2) + '\n')
  console.log(`${out} (${(total / FPS).toFixed(1)} s)`)
} finally {
  await browser.close()
}
