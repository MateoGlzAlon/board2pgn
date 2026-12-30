import test from 'node:test'
import assert from 'node:assert/strict'
import { chessAt } from '../src/game/game.js'
import { OPENINGS, openingOf, position } from '../src/game/openings.js'

const game = line => line.split(' ').map(san => ({ san }))

test('each line is legal and well written, and no two reach the same position', () => {
  const seen = new Map()
  for (const { name, line } of OPENINGS) {
    const chess = chessAt(game(line))
    assert.equal(chess.history().join(' '), line, name)
    assert.equal(seen.get(position(chess)), undefined, `${name}: ${line}`)
    seen.set(position(chess), name)
    assert.equal(openingOf(game(line)), name)
  }
})

test('another order of moves gives the same name', () => {
  assert.equal(openingOf(game('e4 e5 Nc3 Nf6 Nf3 Nc6')), 'Four Knights Game')
  assert.equal(openingOf(game('c4 e6 Nc3 d5 d4 Nf6 Nf3 c5')), 'Semi-Tarrasch Defense')
  assert.equal(openingOf(game('Nf3 c5 e4 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6')), 'Sicilian Defense, Najdorf Variation')
  assert.equal(openingOf(game('Nf3 Nf6 c4 g6 Nc3 Bg7 e4 d6 d4 O-O Be2')), "King's Indian Defense, Classical Variation")
  assert.equal(openingOf(game('d4 Nf6 c4 e6 Nf3 d5 Nc3 Be7')), "Queen's Gambit Declined")
  assert.equal(openingOf(game('d4 d5 Nf3 Nf6 c4 e6')), "Queen's Gambit Declined")
  assert.equal(openingOf(game('d4 d5 Nf3 Nf6 c4 c6')), 'Slav Defense')
  assert.equal(openingOf(game('d4 e6 e4 d5 e5')), 'French Defense, Advance Variation')
})

test('it keeps the last name the game went through, up to a gap', () => {
  assert.equal(openingOf([]), '')
  assert.equal(openingOf(game('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 h3 h6')), 'Ruy Lopez, Closed')
  const gap = { gap: true, fen: chessAt(game('e4 e5 Nf3 Nc6 Bb5')).fen() }
  assert.equal(openingOf([...game('e4 c5'), gap, ...game('a6')]), 'Sicilian Defense')
  assert.equal(openingOf([gap, ...game('a6')]), '')
})
