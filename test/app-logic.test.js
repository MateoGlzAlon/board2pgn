import test from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { boardProjection, validCorners, cornersFromUrl } from '../src/geometry.js'
import { buildPgn, spanish } from '../src/game.js'

const quad = [[100, 50], [500, 80], [620, 400], [20, 380]]

test('la proyección pasa por las esquinas y conserva las diagonales', () => {
  const p = boardProjection(quad)
  ;[[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], i) =>
    p(u, v).forEach((n, k) => assert.ok(Math.abs(n - quad[i][k]) < 1e-6)))
  const [x, y] = p(0.5, 0.5), [a, b, c, d] = quad
  const off = (m, n) => (n[0] - m[0]) * (y - m[1]) - (n[1] - m[1]) * (x - m[0])
  assert.ok(Math.abs(off(a, c)) < 1e-6 && Math.abs(off(b, d)) < 1e-6)
})

test('rechaza esquinas cruzadas, al revés o incompletas', () => {
  assert.ok(validCorners(quad))
  assert.ok(!validCorners([...quad].reverse()))
  assert.ok(!validCorners([quad[0], quad[2], quad[1], quad[3]]))
  assert.deepEqual(cornersFromUrl('?corners=' + quad.flat()), quad)
  assert.equal(cornersFromUrl('?corners=1,2,3'), null)
  assert.equal(cornersFromUrl(''), null)
})

test('el PGN se puede volver a leer, con nombres raros y resultado', () => {
  const moves = ['f3', 'e5', 'g4', 'Qh4#'].map(san => ({ san }))
  const pgn = buildPgn({ moves, white: 'Ana "la Torre" \\', black: '', result: '*', date: '2026-12-27' })
  const chess = new Chess()
  chess.loadPgn(pgn)
  assert.deepEqual(chess.history(), ['f3', 'e5', 'g4', 'Qh4#'])
  assert.equal(chess.getHeaders().Result, '0-1')
  assert.equal(chess.getHeaders().Black, '?')
  assert.match(pgn, /0-1\n$/)
  assert.match(buildPgn({ moves: moves.slice(0, 2), result: '1/2-1/2', date: '2026-12-27' }), /1\/2-1\/2\n$/)
  assert.equal(spanish('Nxf7+'), 'Cxf7+')
})
