import test from 'node:test'
import assert from 'node:assert/strict'
import { makeScene, makeShot } from '../src/model/training/stills.js'

test('the labels of a synthetic picture say what is on each square', () => {
  let unknown = 0
  for (let i = 0; i < 120; i++) {
    const cfg = makeScene(9e6 + i, i % 2 === 1), shot = makeShot(cfg, 9e7 + i)
    assert.deepEqual(makeShot(cfg, 9e7 + i), shot, 'the same seed gives the same picture')
    assert.match(shot.sq, /^[.wb?]{64}$/)
    const at = Array(64).fill('.')
    for (const p of shot.pieces) if (p.sq !== undefined) {
      assert.ok(Math.round(p.z + 3.5) * 8 + Math.round(p.x + 3.5) === p.sq, 'every piece is inside its square')
      at[p.sq] = p.color
    }
    ;[...shot.sq].forEach((c, s) => c === '?' ? unknown++ : assert.equal(c, at[s]))
    for (const p of shot.pieces) if (p.heldBy !== undefined) assert.equal(shot.sq[Math.round(p.z + 3.5) * 8 + Math.round(p.x + 3.5)], '?', 'under a piece in the air')
  }
  assert.ok(unknown > 0)
})
