import test from 'node:test'
import assert from 'node:assert/strict'
import { boardProjection } from '../src/corners/corners.js'
import { findCorners } from '../src/corners/find-corners.js'

const W = 640, H = 480

// A picture with boards in the initial position: { corners, from }, from: the first of its rows that has pieces
function draw(boards) {
  const rgba = new Uint8ClampedArray(W * H * 4).fill(110), n = 1600
  for (const corners of boards) {
    const at = boardProjection(corners)
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const u = i / n * 8, v = j / n * 8, row = Math.floor(v), piece = (row < 2 || row > 5) && Math.hypot(u % 1 - 0.5, v % 1 - 0.5) < 0.33
      const [x, y] = at(u / 8, v / 8).map(Math.floor)
      if (x >= 0 && y >= 0 && x < W && y < H) rgba.fill(piece ? row < 2 ? 35 : 215 : (Math.floor(u) + row) % 2 ? 80 : 190, (y * W + x) * 4, (y * W + x) * 4 + 3)
    }
  }
  return rgba
}
const off = (a, b) => Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1])))
const BOARD = [[200, 130], [500, 150], [560, 430], [120, 400]]

test('finds the board from any side, with White on ranks 1 and 2', () => {
  for (const turns of [0, 1, 2, 3]) {
    const corners = BOARD.map((_, i) => BOARD[(i + turns) % 4]), found = findCorners(draw([corners]), W, H)
    assert.ok(found.sure && off(found.corners, corners) < 3, `turned ${turns}: ${JSON.stringify(found)}`)
  }
})

test('takes the real board and not a digital one in a corner of the video', () => {
  const digital = [[10, 10], [130, 10], [130, 130], [10, 130]]
  assert.ok(off(findCorners(draw([digital, BOARD]), W, H).corners, BOARD) < 3)
  assert.equal(findCorners(draw([digital]), W, H), null)
})

test('does not see a board where there is none', () => {
  assert.equal(findCorners(draw([]), W, H), null)
  const noise = new Uint8ClampedArray(W * H * 4)
  let seed = 5
  for (let i = 0; i < noise.length; i++) noise[i] = (seed = seed * 16807 % 2147483647) % 256
  assert.equal(findCorners(noise, W, H), null)
})
