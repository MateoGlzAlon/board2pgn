import test from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { boardProjection, validCorners, cornersFromUrl } from '../src/corners.js'
import { buildPgn, chessAt, loadGame } from '../src/game.js'
import { readSpeed, stepSpeed } from '../src/speed.js'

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

test('the PGN reads back, with odd names and a result', () => {
  const moves = ['f3', 'e5', 'g4', 'Qh4#'].map(san => ({ san }))
  const pgn = buildPgn({ moves, white: 'Ann "the Rook" \\', black: '', result: '*', date: '2026-12-27' })
  const chess = new Chess()
  chess.loadPgn(pgn)
  assert.deepEqual(chess.history(), ['f3', 'e5', 'g4', 'Qh4#'])
  assert.equal(chess.getHeaders().Result, '0-1')
  assert.equal(chess.getHeaders().Black, '?')
  assert.match(pgn, /0-1\n$/)
  assert.match(buildPgn({ moves: moves.slice(0, 2), result: '1/2-1/2', date: '2026-12-27' }), /1\/2-1\/2\n$/)
})

const GAP = { gap: true, fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/2P2N2/PP1P1PPP/RNBQK2R b KQkq - 0 4', t: 3000 }
const withGap = [{ san: 'e4' }, { san: 'e5' }, GAP, { san: 'Nf6' }, { san: 'd3' }]

test('the board after a gap goes on from its position', () => {
  assert.equal(chessAt(withGap, 3).fen(), GAP.fen)
  assert.deepEqual(chessAt(withGap).history(), ['Nf6', 'd3'])
  assert.deepEqual(chessAt(withGap, 2).history(), ['e4', 'e5'])
})

test('the PGN has one game per stretch, and only the last has the result', () => {
  const read = pgn => pgn.split(/\n\n(?=\[)/).map(text => { const c = new Chess(); c.loadPgn(text); return c })
  const games = read(buildPgn({ moves: withGap, white: 'Ann', black: 'Bob', result: '1-0', date: '2026-12-28' }))
  assert.deepEqual(games.map(g => g.history()), [['e4', 'e5'], ['Nf6', 'd3']])
  assert.deepEqual(games.map(g => g.getHeaders().Result), ['*', '1-0'])
  assert.deepEqual(games.map(g => g.getHeaders().White + g.getHeaders().Date), ['Ann2026.12.28', 'Ann2026.12.28'])
  assert.deepEqual([games[0].getHeaders().SetUp, games[1].getHeaders().SetUp, games[1].getHeaders().FEN], [undefined, '1', GAP.fen])
  const ends = read(buildPgn({ moves: withGap.slice(0, 3), result: '*', date: '2026-12-28' }))
  assert.equal(ends.at(-1).fen(), GAP.fen, 'a gap at the end keeps its position')
  assert.equal(read(buildPgn({ moves: withGap.slice(2), result: '*', date: '2026-12-28' })).length, 1, 'no empty game before a gap at the start')
})

test('a saved game can have gaps, but not a damaged position', () => {
  const load = moves => {
    globalThis.localStorage = { getItem: () => JSON.stringify({ moves }) }
    try { return loadGame().moves } finally { delete globalThis.localStorage }
  }
  assert.deepEqual(load(withGap), withGap)
  for (const fen of ['nonsense', GAP.fen.replace('RNBQK2R', 'RNBQ3R'), undefined]) assert.deepEqual(load([{ ...GAP, fen }]), [])
})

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
