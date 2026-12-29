import test from 'node:test'
import assert from 'node:assert/strict'
import { boardProjection } from '../src/corners/corners.js'
import { refineCorners } from '../src/corners/refine-corners.js'

const W = 640, H = 360
let seed = 1
const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
const noise = size => (random() - 0.5) * size

// Flat board seen in perspective, with round pieces in the initial position.
function draw(corners, { pieces = true, board = true } = {}) {
  const px = new Uint8ClampedArray(W * H * 4).fill(255)
  const [a, b, c, d] = corners, at = boardProjection(corners)
  const paint = (x, y, v) => { const i = (y * W + x) * 4; px[i] = px[i + 1] = px[i + 2] = v }
  const sum = new Float32Array(W * H), count = new Float32Array(W * H) // like a camera, a pixel on an edge mixes both sides
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) paint(x, y, 110 + noise(12))
  if (!board) return px
  const span = Math.ceil(3 * Math.max(...[[a, b], [b, c], [c, d], [d, a]].map(([p, q]) => Math.hypot(p[0] - q[0], p[1] - q[1]))))
  for (let j = 0; j < span; j++) for (let i = 0; i < span; i++) {
    const u = (i + 0.5) / span * 8, v = (j + 0.5) / span * 8, file = Math.floor(u), row = Math.floor(v)
    const [x, y] = at(u / 8, v / 8).map(Math.floor)
    const piece = pieces && (row < 2 || row > 5) && Math.hypot(u % 1 - 0.5, v % 1 - 0.5) < 0.33
    sum[y * W + x] += piece ? (row < 2 ? 35 : 215) : (file + row) % 2 ? 80 : 190
    count[y * W + x]++
  }
  count.forEach((n, i) => { if (n) paint(i % W, Math.floor(i / W), sum[i] / n + noise(12)) })
  return px
}

const VIEWS = {
  overhead: [[180, 30], [480, 30], [480, 330], [180, 330]],
  diagonal: [[230, 50], [450, 60], [520, 320], [130, 300]],
  small: [[260, 100], [420, 100], [440, 270], [240, 265]],
}
const error = (a, b) => Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1])))
const mark = (corners, size) => corners.map(([x, y]) => {
  const angle = random() * 2 * Math.PI, r = Math.sqrt(random()) * size
  return [x + r * Math.cos(angle), y + r * Math.sin(angle)]
})
const turn = (corners, k) => corners.map((_, i) => corners[(i + k) % 4])

for (const [name, corners] of Object.entries(VIEWS)) {
  test(`${name} view: marks up to 3 % off snap to the grid`, () => {
    const px = draw(corners)
    for (let i = 0; i < 8; i++) {
      const result = refineCorners(px, W, H, mark(corners, W * 0.03))
      assert.equal(result.confident, true)
      assert.equal(result.flipped, 0)
      assert.ok(error(result.corners, corners) < 1.5, `off by ${error(result.corners, corners)}`)
    }
  })
}

test('exact corners stay where they are', () => {
  for (const corners of Object.values(VIEWS)) assert.deepEqual(refineCorners(draw(corners), W, H, corners), { corners, confident: true, flipped: 0 })
})

test('tells how far the board is turned and keeps the marked order', () => {
  const corners = VIEWS.diagonal, px = draw(corners)
  for (const k of [1, 2, 3]) {
    const { corners: found, flipped } = refineCorners(px, W, H, mark(turn(corners, k), 8))
    assert.equal(flipped, 360 - 90 * k)
    assert.ok(error(found, turn(corners, k)) < 1.5)
    assert.ok(error(turn(found, flipped / 90), corners) < 1.5)
  }
})

test('an empty board is not enough: a grid one square away looks the same', () => {
  const { corners, flipped } = refineCorners(draw(VIEWS.overhead, { pieces: false }), W, H, VIEWS.overhead)
  assert.equal(flipped, null)
  assert.ok(error(corners, VIEWS.overhead) < 1.5)
})

test('without a board, or with marks far away, the corners come back untouched', () => {
  const far = VIEWS.small.map(([x, y]) => [x - 150, y - 60])
  for (const [px, marked] of [[draw(VIEWS.overhead, { board: false }), VIEWS.overhead], [draw(VIEWS.small), far], [draw(VIEWS.small), turn(VIEWS.small, 1).reverse()]]) {
    assert.deepEqual(refineCorners(px, W, H, marked), { corners: marked, confident: false, flipped: null })
  }
})
