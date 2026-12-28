import test from 'node:test'
import assert from 'node:assert/strict'
import { orderCorners, turnCorners, validCorners } from '../src/corners.js'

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
