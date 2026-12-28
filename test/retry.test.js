import test from 'node:test'
import assert from 'node:assert/strict'
import { isSettled, isTime, mayRetry, nextTry, verdict } from '../src/retry.js'

const game = (...sans) => sans.map((san, i) => ({ san, t: (i + 1) * 10000 }))
const base = game('e4', 'e5', 'Nf3', 'Nc6', 'Bb5'), problem = { goal: 60, base, sure: 5, fix: null }
const at = (t, ...types) => ({ t, events: types.map(type => ({ type })) })
const tries = (...passed) => passed.map((passed, i) => ({ attempt: i + 1, moves: base, passed }))

test('each try goes further back, and they end when two can no longer agree', () => {
  const plan = (p, ...passed) => { const n = nextTry(p, tries(...passed)); return n && [n.attempt, n.moves.length, Math.floor(n.from)] }
  assert.deepEqual([plan(problem), plan(problem, false), plan(problem, true, false)], [[1, 5, 50], [2, 4, 40], [3, 2, 20]])
  assert.equal(plan(problem, false, false), null)
  assert.equal(plan(problem, true, false, true), null)
  assert.deepEqual(plan({ ...problem, sure: 2 }), [1, 2, 20], 'from the moves that are trusted')
  assert.ok(nextTry(problem, []).from > 50, 'some pictures later')
})

test('what was corrected by hand is not looked at again', () => {
  const kept = fix => [[], [true]].map(done => nextTry({ ...problem, fix }, tries(...done))).map(p => p && [p.moves.length, Math.floor(p.from)])
  assert.deepEqual(kept({ count: 4, t: 45 }), [[5, 50], [4, 45]])
  assert.deepEqual(kept({ count: 5, t: 60 }), [null, null])
  assert.ok(!mayRetry({ ...problem, sure: 3, fix: { count: 4, t: 45 } }, null, 0, 100), 'the doubt is about what was typed')
  const undone = { ...problem, base: base.slice(0, 4), sure: 4, fix: { count: 4, t: 45, undone: 'Bb5' } }
  assert.equal(verdict(undone, base, at(63)), 'lost')
  assert.equal(verdict(undone, game('e4', 'e5', 'Nf3', 'Nc6', 'Bc4'), at(63)), 'passed')
})

test('a try passes if it goes past the problem with something new', () => {
  const more = [...base, { san: 'a6', t: 58000 }]
  assert.equal(verdict(problem, more, at(61)), 'on')
  assert.equal(verdict(problem, more, at(62)), 'passed')
  assert.equal(verdict(problem, more, at(61, 'move', 'illegal')), 'lost')
  assert.equal(verdict(problem, more, at(55, 'ambiguous')), 'passed')
  assert.equal(verdict(problem, base, at(62)), 'lost', 'nothing new')
  assert.equal(verdict(problem, base.slice(0, 4), at(62)), 'lost', 'fewer moves')
  assert.equal(verdict(problem, more, { t: Infinity, events: [], ended: true }), 'passed')
  assert.equal(verdict({ ...problem, sure: 2 }, game('e4', 'e5', 'Nc3'), at(62)), 'passed', 'invented moves do not count')
})

test('a try with a move in doubt is lost, but not one whose board is just ahead', () => {
  const more = [...base, { san: 'a6', t: 58000 }], doubt = (ply, t) => ({ ...at(t), doubt: { ply, t: 61000 } })
  assert.equal(verdict(problem, more, doubt(5, 61)), 'lost')
  assert.equal(verdict(problem, more, doubt(6, 61)), 'on')
  assert.equal(verdict(problem, more, doubt(6, 65)), 'on')
  assert.equal(verdict(problem, more, doubt(6, 66)), 'lost', 'no move has explained the board')
  assert.equal(verdict(problem, more, { ...doubt(6, 62), ended: true }), 'lost')
})

test('two tries have to come to the same position', () => {
  const line = (...sans) => ({ passed: true, moves: game('e4', 'e5', ...sans) }), lost = { ...line('Nf3'), passed: false }
  assert.ok(!isSettled([line('Nf3')]))
  assert.ok(isSettled([line('Nf3'), line('Nf3')]))
  assert.ok(isSettled([line('Nf3', 'Nc6', 'Nc3'), line('Nc3', 'Nc6', 'Nf3')]), 'in another order')
  assert.ok(isSettled([line('Nf3', 'Nc6'), line('Nf3')]), 'one move ahead')
  assert.ok(!isSettled([line('Nf3'), line('Nc3')]))
  assert.ok(!isSettled([lost, line('Nf3')]))
  assert.ok(!isSettled([line('Nf3'), lost]))
  assert.ok(isSettled([line('Nf3'), line('Nc3'), line('Nf3')]))
})

test('acts at once if a move is in doubt, and otherwise gives the next move some time', () => {
  assert.ok(isTime(60, 60, 3, 5))
  assert.ok(!isTime(64, 60, 5, 5))
  assert.ok(isTime(65, 60, 5, 5))
})

test('looks again only if a certain move is in doubt, and not in fast games', () => {
  assert.ok(mayRetry({ ...problem, sure: 4 }, null, 0, 100))
  assert.ok(!mayRetry(problem, null, 0, 100), 'all the moves are trusted')
  assert.ok(!mayRetry({ ...problem, sure: 4, fast: true }, null, 0, 100))
})

test('the same problem is not looked at twice, nor for too long', () => {
  const may = (goal, last, base = problem.base, spent = 0) => mayRetry({ ...problem, goal, base, sure: base.length - 1 }, last, spent, 100)
  assert.ok(may(60, null, base, 79))
  assert.ok(!may(60, null, base, 80))
  assert.ok(!may(60, { goal: 60, failed: false }))
  assert.ok(may(70, { goal: 60, failed: false }))
  assert.ok(!may(70, { goal: 60, failed: true }), 'no new move since then')
  assert.ok(may(70, { goal: 60, failed: true }, [...base, { san: 'a6', t: 65000 }]))
  assert.ok(!may(70, { goal: 60, failed: true }, base.slice(0, 1)))
})
