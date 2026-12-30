import assert from 'node:assert/strict'
import test from 'node:test'
import { spoken } from '../src/ui/sound.js'

test('says a move in words', () => {
  const words = { e4: 'e 4', Nf3: 'knight f 3', exd5: 'e takes d 5', 'Nxe5+': 'knight takes e 5, check', Nbd2: 'knight b d 2', R1xa3: 'rook 1 takes a 3',
    'O-O': 'castles kingside', 'O-O-O#': 'castles queenside, checkmate', 'dxc8=Q+': 'd takes c 8 promotes to queen, check', 'Qh4xe1#': 'queen h 4 takes e 1, checkmate' }
  for (const [san, text] of Object.entries(words)) assert.equal(spoken(san), text)
})
