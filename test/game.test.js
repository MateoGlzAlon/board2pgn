import test from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { analysisUrl, buildPgn, chessAt, forgetOldGame, loadGame, materialText, newGame, renameSaved, replaceMove, resultOf, takenPieces } from '../src/game/game.js'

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

test('the material and the address of the analysis', () => {
  const play = line => line.split(' ').map(san => ({ san }))
  assert.equal(materialText(chessAt(play('e4 d5'))), '')
  assert.equal(materialText(chessAt(play('e4 d5 exd5'))), 'White +1')
  assert.equal(materialText(chessAt(play('e4 e5 Qh5 Nf6 a3 Nxh5'))), 'Black +9')
  const pgn = new URL(analysisUrl({ ...newGame(), moves: play('e4 d5 Bb5+ c6'), white: 'José & Co', whiteElo: '1650' })).searchParams.get('pgn')
  assert.match(pgn, /\[White "José & Co"\]/)
  assert.match(pgn, /\[WhiteElo "1650"\]/)
  assert.doesNotMatch(pgn, /BlackElo/)
  assert.match(pgn, /1\. e4 d5 2\. Bb5\+ c6 \*/)
  assert.equal(analysisUrl({ moves: withGap }), null)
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

test('the first visit after each make deprovision deletes the saved games, once', () => {
  const kept = new Map()
  globalThis.localStorage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: k => kept.delete(k) }
  try {
    const left = id => { kept.set('board2pgn', 'a game'); forgetOldGame(id); return kept.has('board2pgn') }
    assert.deepEqual([left(''), left(undefined), left('1'), left('1'), left('2'), left('2')], [true, true, false, true, false, true])
    kept.set('board2pgn-games', 'older games')
    forgetOldGame('2')
    assert.ok(kept.has('board2pgn-games'))
    forgetOldGame('3')
    assert.ok(!kept.has('board2pgn-games'), 'also the ones of the library')
  } finally { delete globalThis.localStorage }
})

test('changing a move keeps the later ones that are still possible', () => {
  const chess = new Chess()
  const moves = ['d4', 'd5', 'Nf3', 'Nf6', 'Nbd2', 'e6'].map((san, t) => { const { from, to } = chess.move(san); return { san, from, to, t } })
  const changed = (ply, san) => replaceMove(moves, ply, san).map(m => m.san)
  assert.deepEqual(changed(1, 'c5'), ['d4', 'c5', 'Nf3', 'Nf6', 'Nbd2', 'e6'])
  assert.deepEqual(changed(2, 'g3'), ['d4', 'd5', 'g3', 'Nf6', 'Nd2', 'e6'], 'the text of a later move can change')
  assert.deepEqual(changed(3, 'e6'), ['d4', 'd5', 'Nf3', 'e6', 'Nbd2'], 'it stops at a move that cannot be played')
  assert.deepEqual(replaceMove(moves, 1, 'c5')[1], { san: 'c5', from: 'c7', to: 'c5', t: 1 })
  const promoted = ['a4', 'b5', 'axb5', 'a6', 'bxa6', 'Bb7', 'axb7', 'Nc6', 'bxa8=N', 'd5'].map(san => ({ san }))
  assert.equal(replaceMove(promoted, 7, 'd6')[8].san, 'bxa8=N')
  assert.deepEqual(replaceMove(withGap, 0, 'd4').slice(-3), withGap.slice(-3), 'after missed moves nothing changes')
})

test('a game saved with the old name of the app is kept, also after make deprovision', () => {
  const kept = new Map([['digichess', 'a game'], ['digichess-deprovisioned', '1']])
  globalThis.localStorage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: k => kept.delete(k) }
  try {
    renameSaved()
    forgetOldGame('1')
    assert.deepEqual([...kept], [['board2pgn', 'a game'], ['board2pgn-deprovisioned', '1']])
    kept.set('digichess', 'an older game')
    renameSaved()
    assert.deepEqual([...kept.values()], ['a game', '1'], 'a newer game is not replaced')
  } finally { delete globalThis.localStorage }
})

test('the position decides a result that is not set', () => {
  const mate = chessAt(['f3', 'e5', 'g4', 'Qh4#'].map(san => ({ san })))
  assert.deepEqual([resultOf(mate, '*'), resultOf(mate, '1/2-1/2'), resultOf(new Chess(), '*')], ['0-1', '1/2-1/2', '*'])
})

test('each new game has its own id, and an unknown date is written as such', () => {
  assert.match(newGame().id, /^[a-z0-9]{8,32}$/)
  assert.notEqual(newGame().id, newGame().id)
  for (const date of ['', undefined]) assert.match(buildPgn({ moves: [{ san: 'e4' }], result: '*', date }), /\[Date "\?{4}\.\?\?\.\?\?"\]/)
})

test('the pieces that were taken, also after a promotion', () => {
  const taken = line => takenPieces(chessAt(line.split(' ').map(san => ({ san }))))
  assert.deepEqual(taken('e4 d5 exd5 Qxd5'), { w: ['p'], b: ['p'] })
  assert.deepEqual(taken('a4 b5 axb5 a6 bxa6 Bb7 axb7 h6 bxa8=Q'), { w: ['r', 'b', 'p', 'p'], b: [] }, 'the new queen is a pawn that was not taken')
})
