import test from 'node:test'
import assert from 'node:assert/strict'
import { boardProjection, cornersFromUrl, orderCorners, turnCorners, validCorners } from '../src/corners/corners.js'

const VIEWS = {
  front: [[120, 60], [520, 60], [600, 440], [40, 440]],
  tilted: [[180, 90], [530, 40], [610, 400], [60, 450]],
  overhead: [[100, 20], [540, 24], [536, 460], [96, 456]],
}
const permutations = list => list.length < 2 ? [list] : list.flatMap((p, i) => permutations(list.toSpliced(i, 1)).map(rest => [p, ...rest]))

test('four taps in any order become a8, h8, h1, a1 with White at the bottom', () => {
  for (const [name, corners] of Object.entries(VIEWS)) for (const taps of permutations(corners)) {
    const before = structuredClone(taps)
    assert.deepEqual(orderCorners(taps), corners, name)
    assert.deepEqual(taps, before, 'the taps are not changed')
  }
})

test('with earlier corners, the order follows them however the board is turned', () => {
  for (const [name, corners] of Object.entries(VIEWS)) for (const turns of [0, 1, 2, 3]) {
    const like = turnCorners(corners, turns)
    const moved = like.map(([x, y], i) => [x + [9, -8, 7, -9][i], y + [8, 9, -8, -7][i]])
    for (const taps of permutations(moved)) assert.deepEqual(orderCorners(taps, like), moved, `${name}, ${turns} turns`)
  }
})

test('turning keeps the corners valid and four turns bring them back', () => {
  const { front } = VIEWS
  assert.deepEqual(turnCorners(front, 1), [front[1], front[2], front[3], front[0]])
  assert.ok(validCorners(turnCorners(front, 1)))
  assert.deepEqual([1, 1, 1, 1].reduce(turnCorners, front), front)
})

const quad = [[100, 50], [500, 80], [620, 400], [20, 380]]

test('the projection hits the corners and keeps the diagonals', () => {
  const p = boardProjection(quad)
  ;[[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], i) =>
    p(u, v).forEach((n, k) => assert.ok(Math.abs(n - quad[i][k]) < 1e-6)))
  const [x, y] = p(0.5, 0.5), [a, b, c, d] = quad
  const off = (m, n) => (n[0] - m[0]) * (y - m[1]) - (n[1] - m[1]) * (x - m[0])
  assert.ok(Math.abs(off(a, c)) < 1e-6 && Math.abs(off(b, d)) < 1e-6)
})

test('rejects crossed, reversed or incomplete corners', () => {
  assert.ok(validCorners(quad))
  assert.ok(!validCorners([...quad].reverse()))
  assert.ok(!validCorners([quad[0], quad[2], quad[1], quad[3]]))
  assert.deepEqual(cornersFromUrl('?corners=' + quad.flat()), quad)
  assert.equal(cornersFromUrl('?corners=1,2,3'), null)
  assert.equal(cornersFromUrl(''), null)
})
