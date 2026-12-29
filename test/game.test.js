import test from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { buildPgn, chessAt, forgetOldGame, loadGame } from '../src/game/game.js'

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

test('the first visit after each make deprovision deletes the saved game, once', () => {
  const kept = new Map()
  globalThis.localStorage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: k => kept.delete(k) }
  try {
    const left = id => { kept.set('digichess', 'a game'); forgetOldGame(id); return kept.has('digichess') }
    assert.deepEqual([left(''), left(undefined), left('1'), left('1'), left('2'), left('2')], [true, true, false, true, false, true])
  } finally { delete globalThis.localStorage }
})
