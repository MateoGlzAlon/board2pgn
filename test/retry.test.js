import test from 'node:test'
import assert from 'node:assert/strict'
import { isBetter, mayRetry, nextTry, TRIES, verdict } from '../src/retry.js'

const game = (...sans) => sans.map((san, i) => ({ san, t: (i + 1) * 10000 }))
const base = game('e4', 'e5', 'Nf3', 'Nc6', 'Bb5'), problem = { goal: 60, base, sure: 5, fix: null }
const at = (t, ...types) => ({ t, events: types.map(type => ({ type })) })

test('each try goes further back, and they end', () => {
  const tries = []
  for (let plan, done = 0; (plan = nextTry(problem, done)); done = plan.attempt) tries.push([plan.attempt, plan.moves.length, plan.from])
  assert.deepEqual(tries, [[1, 5, 50], [2, 4, 40], [3, 2, 20]])
  assert.deepEqual(nextTry({ goal: 5, base: [], sure: 0, fix: null }, 0).from, 0)
  assert.equal(nextTry(problem, TRIES.length), null)
})

test('what was corrected by hand is not looked at again', () => {
  const kept = fix => [0, 1, 2].map(done => nextTry({ ...problem, fix }, done)).map(p => p && [p.moves.length, p.from])
  assert.deepEqual(kept({ count: 4, t: 45 }), [[5, 50], [4, 45], [4, 45]])
  assert.deepEqual(kept({ count: 5, t: 60 }), [null, null, null])
  const undone = { ...problem, base: base.slice(0, 4), sure: 4, fix: { count: 4, t: 45, undone: 'Bb5' } }
  assert.equal(verdict(undone, base, at(63)), 'lost')
  assert.equal(verdict(undone, game('e4', 'e5', 'Nf3', 'Nc6', 'Bc4'), at(63)), 'won')
})

test('a try wins if it goes past the problem with something new', () => {
  const more = [...base, { san: 'a6', t: 58000 }]
  assert.equal(verdict(problem, more, at(61)), 'on')
  assert.equal(verdict(problem, more, at(62)), 'won')
  assert.equal(verdict(problem, more, at(61, 'move', 'illegal')), 'lost')
  assert.equal(verdict(problem, more, at(55, 'ambiguous')), 'won')
  assert.equal(verdict(problem, base, at(55, 'ambiguous')), 'lost')
  assert.equal(verdict(problem, base, at(62)), 'lost', 'nothing new')
  assert.equal(verdict(problem, base.slice(0, 4), at(62)), 'lost', 'fewer moves')
  assert.equal(verdict(problem, game('e4', 'e5', 'Nf3', 'Nc6', 'Bc4'), at(62)), 'won', 'the last move was another one')
  assert.equal(verdict(problem, more, { t: Infinity, events: [], ended: true }), 'won')
})

test('of two tries that lost, the first one stays unless the other got further', () => {
  const first = { moves: base, sure: 5, t: 60 }, more = [...base, { san: 'a6', t: 58000 }]
  assert.ok(isBetter(problem, first, { moves: more, sure: 6, t: 61 }))
  assert.ok(!isBetter(problem, first, { moves: more, sure: 6, t: 55 }))
  assert.ok(!isBetter(problem, first, { moves: base, sure: 5, t: 61 }))
})

test('the same problem is not looked at twice', () => {
  assert.ok(mayRetry(60, base, null))
  assert.ok(!mayRetry(60, base, { goal: 60, failed: false }))
  assert.ok(mayRetry(70, base, { goal: 60, failed: false }))
  assert.ok(!mayRetry(70, base, { goal: 60, failed: true }), 'no new move since then')
  assert.ok(mayRetry(70, [...base, { san: 'a6', t: 65000 }], { goal: 60, failed: true }))
  assert.ok(!mayRetry(70, [], { goal: 60, failed: true }))
})

test('moves that are not trusted are taken back first, and do not count', () => {
  const doubted = { ...problem, sure: 2 }
  assert.deepEqual([0, 1, 2].map(done => nextTry(doubted, done).moves.length), [2, 1, 0])
  assert.equal(verdict(doubted, game('e4', 'e5', 'Nc3'), at(62)), 'won', 'three good ones beat five invented ones')
  assert.equal(verdict(doubted, game('e4', 'e5'), at(62)), 'lost')
  assert.equal(verdict(doubted, game('e4', 'e5', 'Nc3'), at(61, 'mismatch')), 'lost')
  assert.ok(isBetter(doubted, { moves: base, sure: 2, t: 60 }, { moves: game('e4', 'e5', 'Nc3', 'Nf6'), sure: 3, t: 61 }))
})
