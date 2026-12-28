// Uso: node tools/synth/check.js <video.mp4> <meta.json> <salida.png> <segundo...>
// Dibuja la cuadrícula deducida solo de las 4 esquinas del JSON sobre fotogramas del mp4 final.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'

const [video, json, out, ...times] = process.argv.slice(2)
const { corners, bump, width: W, height: H } = JSON.parse(readFileSync(json))
function grid([p0, p1, p2, p3]) {
  // Homografía del cuadrado unidad (a8, h8, h1, a1) a la imagen
  const dx1 = p1[0] - p2[0], dx2 = p3[0] - p2[0], sx = p0[0] - p1[0] + p2[0] - p3[0]
  const dy1 = p1[1] - p2[1], dy2 = p3[1] - p2[1], sy = p0[1] - p1[1] + p2[1] - p3[1]
  const det = dx1 * dy2 - dx2 * dy1
  const g = (sx * dy2 - dx2 * sy) / det, h = (dx1 * sy - sx * dy1) / det
  const map = (u, v) => {
    const w = g * u + h * v + 1
    return [0, 1].map(k => ((p1[k] - p0[k] + g * p1[k]) * u + (p3[k] - p0[k] + h * p3[k]) * v + p0[k]) / w)
  }
  const line = (a, b) => `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`
  let svg = ''
  for (let i = 0; i <= 8; i++) svg += line(map(i / 8, 0), map(i / 8, 1)) + line(map(0, i / 8), map(1, i / 8))
  for (const [s, f, r] of [['a1', 0, 7], ['h8', 7, 0], ['d1', 3, 7]]) {
    const [x, y] = map((f + .5) / 8, (r + .5) / 8)
    svg += `<text x="${x}" y="${y}">${s}</text>`
  }
  return svg
}
const html = times.map(t => {
  const jpg = execFileSync('ffmpeg', ['-v', 'error', '-ss', t, '-i', video, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '2', '-'], { maxBuffer: 1e8 })
  return `<svg width="${W}" height="${H}" style="display:block"><image href="data:image/jpeg;base64,${jpg.toString('base64')}" width="${W}" height="${H}"/><g stroke="red" fill="none">${grid(bump && t > bump.t + 1 ? bump.corners : corners)}</g></svg>`
}).join('')
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: W, height: H * times.length } })
await page.setContent(`<style>body{margin:0}text{fill:#0ff;stroke:none;font:bold 22px sans-serif}</style>${html}`)
await page.screenshot({ path: out })
await browser.close()
