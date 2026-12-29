import test from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { search } from '../src/model/search.js'
import { index, movesOf, rootGame } from '../src/model/rules.js'

// What the squares look like in a game, 4 pictures a second and a move every 2 s
function film(sans, spoil = () => {}) {
  const game = new Chess(), out = []
  for (let i = 0; i <= sans.length; i++) {
    if (i) game.move(sans[i - 1])
    for (let k = 0; k < 8; k++) {
      const p = game.board().flat().map(c => c ? c.color === 'w' ? [0.01, 0.98, 0.01] : [0.01, 0.01, 0.98] : [0.98, 0.01, 0.01]), cov = Array(64).fill(0)
      spoil(p, cov, i * 8 + k)
      out.push({ t: (i * 8 + k) / 4, p, cov })
    }
  }
  return out
}
const read = frames => { const s = search(); for (const f of frames) s.push(f); return s.moves().map(m => m.san) }
const GAME = 'e4 c5 e5 d5 exd6 e6 Nf3 Nc6 Bb5 Bxd6 O-O Ne7 d4 O-O dxc5 Bxc5 Qxd8 Rxd8'.split(' ')

test('reads captures, en passant and castling', () => assert.deepEqual(read(film(GAME)), GAME))

test('a square read wrong for the whole game does not spoil it', () => {
  assert.deepEqual(read(film(GAME, p => { p[48] = [0.98, 0.01, 0.01] })), GAME) // the pawn on a2 is never seen
})

test('a hand over half of the board only delays the moves', () => {
  assert.deepEqual(read(film(GAME, (p, cov, i) => { if (i % 16 > 8) for (let s = 32; s < 64; s++) { cov[s] = 0.9; p[s] = [0.4, 0.3, 0.3] } })), GAME)
})

test('its rules give the same legal moves as chess.js', () => {
  let pick = 7
  for (let game = 0; game < 4; game++) {
    const chess = new Chess()
    for (let ply = 0; ply < 120 && !chess.isGameOver(); ply++) {
      const legal = chess.moves({ verbose: true }), code = c => c.board().flat().map(p => p ? p.color + p.type : '').join()
      const mine = movesOf(rootGame(chess.fen(), chess.board().flat().map(p => p ? p.color + p.type : ''))).map(g => [g.from, g.to, g.code.join()].join())
      const theirs = legal.filter(m => !m.promotion || m.promotion === 'q').map(m => [index(m.from), index(m.to), code(new Chess(m.after))].join())
      assert.deepEqual(mine.sort(), theirs.sort(), chess.fen())
      pick = pick * 16807 % 2147483647
      chess.move(legal[pick % legal.length])
    }
  }
})
