import test from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { createDetector } from '../src/model/detector.js'

const W = 64, H = 64, BLANK = new Uint8ClampedArray(W * H * 4)
const FEN = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/2P2N2/PP1P1PPP/RNBQK2R b KQkq - 0 4'

// A model that sees the board of `real`, and a hand over the first `hands` squares
async function setUp() {
  const real = new Chess(), look = { hands: 0 }
  const run = async () => {
    const y = new Float32Array(256).fill(-6)
    real.board().flat().forEach((c, s) => { y[(c ? c.color === 'w' ? 1 : 2 : 0) * 64 + s] = 6; if (s < look.hands) y[192 + s] = 6 })
    return y
  }
  const d = await createDetector({ width: W, height: H, corners: [[8, 8], [56, 8], [56, 56], [8, 56]], run })
  let t = 0
  const watch = async (seconds = 2) => {
    const events = []
    for (let i = 0; i < seconds * 4; i++, t += 250) events.push(...await d.push(BLANK, t))
    return events
  }
  return { d, real, look, watch, sans: () => d.history().map(m => m.san ?? m.fen) }
}

test('finds the moves, with their squares and times', async () => {
  const { d, real, watch, sans } = await setUp()
  await watch(); real.move('e4'); await watch(); real.move('e5')
  assert.ok((await watch()).some(e => e.type === 'move'))
  assert.deepEqual(sans(), ['e4', 'e5'])
  assert.deepEqual(d.history()[0], { san: 'e4', from: 'e2', to: 'e4', t: 2000 })
})

test('goes on from the moves and the position it is given', async () => {
  const { d, real, watch, sans } = await setUp()
  d.play('e4'); d.jump(FEN); real.load(FEN); await watch()
  assert.deepEqual(sans(), ['e4', FEN])
  real.move('Nf6'); await watch()
  assert.deepEqual(sans(), ['e4', FEN, 'Nf6'])
})

test('does not find again a move that was undone, and takes the right one by hand', async () => {
  const { d, real, watch, sans } = await setUp()
  await watch(); real.move('e4'); await watch()
  d.undo(); await watch()
  assert.notEqual(sans()[0], 'e4')
  while (sans().length) d.undo()
  d.play('e4'); await watch()
  assert.deepEqual(sans(), ['e4'])
})

test('finds a move that was undone too early, when it is really played', async () => {
  const { d, real, watch, sans } = await setUp()
  await watch(); d.play('e4'); d.undo(); await watch()
  assert.deepEqual(sans(), [])
  real.move('e4'); await watch()
  assert.deepEqual(sans(), ['e4'])
})

test('tells once that the board does not match, and when it cannot be seen', async () => {
  const { real, look, watch } = await setUp()
  real.load('8/8/4k3/8/8/4K3/8/8 w - - 0 1')
  assert.equal((await watch(20)).filter(e => e.type === 'lost').length, 1)
  real.reset(); look.hands = 40
  assert.ok((await watch()).some(e => e.type === 'state' && e.state === 'moving'))
})

test('marks a move that only some pictures showed, and forgets it when they all do', async () => {
  const { d, real, watch } = await setUp()
  await watch(); real.move('e4'); await watch(8)
  assert.equal(d.history()[0].doubt, undefined)
  d.play('e5', true)
  assert.deepEqual(d.history().map(m => !!m.doubt), [false, true], 'a doubt from before stays')
  const plain = await setUp()
  await plain.watch(); plain.real.move('d4')
  for (let i = 0; i < 40; i++) { // the second reading only gets the pictures 0, 6, 12...
    if ((8 + i) % 6 === 0) plain.real.undo()
    await plain.watch(0.25)
    if ((8 + i) % 6 === 0) plain.real.move('d4')
  }
  assert.deepEqual(plain.d.history().map(m => [m.san, m.doubt]), [['d4', true]])
  assert.ok((await plain.watch(10)).some(e => e.type === 'doubt'))
  assert.equal(plain.d.history()[0].doubt, undefined)
})
