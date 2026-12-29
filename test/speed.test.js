import test from 'node:test'
import assert from 'node:assert/strict'
import { readSpeed, stepSpeed } from '../src/video/speed.js'

test('a typed speed takes a comma or a point and stays in range', () => {
  const read = text => readSpeed(text, 3)
  assert.deepEqual(['0,4', ' 0.25 ', '.5', '1,333', '2×'].map(read), [0.4, 0.25, 0.5, 1.33, 2])
  assert.deepEqual(['0', '-2', '0.01', '99'].map(read), [0.1, 0.1, 0.1, 8])
  assert.deepEqual(['', ' ', 'fast', '1,2,3', 'Infinity'].map(read), [3, 3, 3, 3, 3])
  assert.equal(readSpeed('5', 1, 2), 2)
})

test('the arrows go through the useful speeds, also from a typed one', () => {
  const up = [0.1]
  while (up.at(-1) < 8) up.push(stepSpeed(up.at(-1), 1))
  assert.deepEqual(up, [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8])
  assert.deepEqual([stepSpeed(0.4, 1), stepSpeed(0.4, -1), stepSpeed(0.1, -1), stepSpeed(8, 1), stepSpeed(1.7, 1, 2), stepSpeed(2, 1, 2)], [0.5, 0.25, 0.1, 8, 2, 2])
})
