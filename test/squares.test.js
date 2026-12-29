import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { homography } from '../src/model/geometry.js'
import { boardReader, follow, SIZE } from '../src/model/squares.js'

test('the app sees the board exactly as the model did in training', () => {
  // warp.json: what training/board.py makes of this same picture
  const { width, height, corners, pixels, lean } = JSON.parse(readFileSync(new URL('fixtures/warp.json', import.meta.url)))
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rgba.set([(x * 3 + y) % 200 + 20, y * 2 % 180 + 30, (x + y * 2) % 190 + 10, 255], (y * width + x) * 4)
  const reader = boardReader(corners, width, height)
  reader.lean.forEach((v, i) => assert.ok(Math.abs(v - lean[i]) < 0.001, `lean ${i}: ${v}, ${lean[i]}`))
  const board = reader.board(rgba)
  const off = pixels.flatMap(([j, i, ...rgb]) => rgb.map((v, c) => Math.abs(board[(c * SIZE + j) * SIZE + i] - v)))
  assert.ok(Math.max(...off) < 0.03, `${Math.max(...off)}`)
})

// follow.json: what follow() of training/board.py says of these same drawn boards
const drawn = JSON.parse(readFileSync(new URL('fixtures/follow.json', import.meta.url)))
function draw({ real, cover }) {
  const { width, height } = drawn, [a, b, c, d, e, f, g, h] = homography(real), rgba = new Uint8ClampedArray(width * height * 4)
  const at = (x, y) => { // from the picture to the board
    const p = a - g * x, q = b - h * x, r = d - g * y, s = e - h * y, det = p * s - q * r
    return [((x - c) * s - q * (y - f)) / det, (p * (y - f) - (x - c) * r) / det]
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const sum = [0, 0, 0]
    for (let k = 0; k < 16; k++) {
      const [u, v] = at(x + ((k >> 2) + 0.5) / 4, y + (k % 4 + 0.5) / 4)
      const colour = u < 0 || u >= 8 || v < 0 || v >= 8 ? [120, 120, 120] : (Math.floor(u) + Math.floor(v)) % 2 ? [60, 110, 80] : [210, 200, 170]
      colour.forEach((n, i) => { sum[i] += n })
    }
    const over = cover.findLast(([x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1)
    rgba.set([...(over ? over[4] : sum.map(n => Math.floor(n / 16 + 0.5))), 255], (y * width + x) * 4)
  }
  return rgba
}
for (const one of drawn.cases) test(`follows a board that ${one.name} as the model does`, () => {
  const now = follow(draw(one), drawn.width, drawn.height, drawn.corners)
  if (!one.found) return assert.equal(now, drawn.corners)
  now.forEach((p, i) => p.forEach((v, k) => {
    assert.ok(Math.abs(v - one.found[i][k]) < 0.1, `against Python: ${v}, ${one.found[i][k]}`)
    assert.ok(Math.abs(v - one.real[i][k]) < 1, `against the drawing: ${v}, ${one.real[i][k]}`)
  }))
})
