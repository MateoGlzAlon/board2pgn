// Dibuja cuadrícula y siluetas sobre un fotograma: node scripts/overlay.mjs video t salida.png "x,y x,y x,y x,y"
import { spawnSync } from 'node:child_process'
import { camera, silhouette } from '../src/geometry.js'
const [, , video, t, out, cs] = process.argv
const corners = cs.split(' ').map(p => p.split(',').map(Number))
const probe = spawnSync('ffmpeg', ['-v', 'error', '-ss', t, '-i', video, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'ppm', '-'], { maxBuffer: 1e8 }).stdout
const head = probe.subarray(0, 20).toString('latin1').match(/^P6\n(\d+) (\d+)\n255\n/)
const [w, h] = [+head[1], +head[2]], px = probe.subarray(head[0].length)
const line = (a, b, c) => {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]))
  for (let i = 0; i <= n; i++) {
    const x = Math.round(a[0] + (b[0] - a[0]) * i / n), y = Math.round(a[1] + (b[1] - a[1]) * i / n)
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]]) if (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h) px.set(c, ((y + dy) * w + x + dx) * 3)
  }
}
const cam = camera(corners, w, h)
console.log('focal/L', cam.f / Math.max(w, h), 'eye', cam.eye.map(v => v.toFixed(1)).join(' '))
for (let i = 0; i <= 8; i++) { line(cam.project(i, 0, 0), cam.project(i, 8, 0), [255, 0, 0]); line(cam.project(0, i, 0), cam.project(8, i, 0), [255, 0, 0]) }
const back = 'rnbqkbnr'
for (let c = 0; c < 8; c++) for (const [r, ty] of [[0, back[c]], [1, 'p'], [6, 'p'], [7, back[c]]]) {
  const p = silhouette(cam.project, ty, r * 8 + c)
  p.forEach((a, i) => line(a, p[(i + 1) % p.length], [0, 255, 255]))
}
spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', '-', out], { input: probe })
