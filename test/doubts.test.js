import test from 'node:test'
import assert from 'node:assert/strict'
import { doubtful } from '../src/model/doubts.js'

const list = text => text.split(' ').filter(Boolean).map((move, i) => ({ move, t: i }))
const marked = (a, b, until) => doubtful(list(a), list(b), until).map((v, i) => v ? i : -1).filter(i => i >= 0)

test('marks what the other reading does not have, or has besides', () => {
  assert.deepEqual(marked('a b c d', 'a b c d'), [])
  assert.deepEqual(marked('a b c d', 'a b d'), [2], 'an extra move')
  assert.deepEqual(marked('a b d', 'a b c d'), [2], 'a missed move: the one after it')
  assert.deepEqual(marked('a x c', 'a b c'), [1], 'another move: only that one')
  assert.deepEqual(marked('a b', 'a b c'), [1], 'missed at the end: the last one')
  assert.deepEqual(marked('', 'a'), [])
  assert.deepEqual(marked('a b', ''), [0, 1])
})

test('waits for the slower reading before doubting the newest moves', () => {
  assert.deepEqual(marked('a b c', 'a', 1), [1])
  assert.deepEqual(marked('a b', 'a b c', 1), [], 'c is still too new')
})
