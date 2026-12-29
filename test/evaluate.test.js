import test from 'node:test'
import assert from 'node:assert/strict'
import { compare } from '../tools/measure/evaluate.js'

test('compares a list of moves with the real game', () => {
  const game = ['e4', 'e5', 'Nf3', 'Nc6']
  assert.deepEqual(compare(game, game), { total: 4, start: 4, found: 4, extra: 0, exact: true })
  assert.deepEqual(compare(game, ['e4', 'c5', 'Nf3', 'Nc6']), { total: 4, start: 1, found: 3, extra: 1, exact: false })
  assert.deepEqual(compare(game, [...game, 'Bb5']), { total: 4, start: 4, found: 4, extra: 1, exact: false })
  assert.deepEqual(compare(game, []), { total: 4, start: 0, found: 0, extra: 0, exact: false })
})
