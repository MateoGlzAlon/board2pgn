import test from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { createDetector } from '../src/detector.js'
import { movesOf, rootGame } from '../src/rules.js'

// Tiny overhead renderer: flat squares, round pieces with a highlight, a little noise.
const SIZE = 360, M = 20, Q = 40
const corners = [[M, M], [M + 8 * Q, M], [M + 8 * Q, M + 8 * Q], [M, M + 8 * Q]]
let seed = 1
const noise = () => ((seed = seed * 16807 % 2147483647) / 2147483647 - 0.5) * 4

let light = [225, 220, 205] // the colour of the light squares
function draw(fen, pushed = {}) {
  const board = new Chess(fen, { skipValidation: true }).board().flat()
  const px = new Uint8ClampedArray(SIZE * SIZE * 4)
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const c = Math.floor((x - M) / Q), r = Math.floor((y - M) / Q)
    let rgb = [90, 60, 40]
    if (c >= 0 && c < 8 && r >= 0 && r < 8) {
      rgb = (c + r) % 2 ? [40, 100, 60] : light
      const [px0, py0] = pushed['abcdefgh'[c] + (8 - r)] ?? [0, 0]
      const pc = board[r * 8 + c], dx = x - M - (c + 0.5) * Q - px0, dy = y - M - (r + 0.5) * Q - py0, d = Math.hypot(dx, dy)
      if (pc && d < 13) {
        const shine = Math.hypot(dx + 4, dy + 4) < 3 ? 40 : 0
        rgb = (pc.color === 'w' ? [205, 165, 105] : [35, 33, 36]).map(v => v + shine - d)
      }
    }
    const o = (y * SIZE + x) * 4, n = noise()
    for (let i = 0; i < 3; i++) px[o + i] = rgb[i] + n
    px[o + 3] = 255
  }
  return px
}

const START = new Chess().fen()
const after = (...sans) => { const c = new Chess(); sans.forEach(m => c.move(m)); return c.fen() }

const isNews = e => !['state', 'mismatch'].includes(e.type)

function rig() {
  const d = createDetector({ width: SIZE, height: SIZE, corners })
  let t = 0
  // Shows a position for some time and returns the events, without state changes and mismatches
  const show = (fen, ms = 2500, pushed) => {
    const px = draw(fen, pushed), out = []
    for (const end = t + ms; t < end; t += 125) out.push(...d.push(px.slice(), t))
    return out.filter(isNews)
  }
  return { d, show }
}
const sans = events => events.map(e => e.type === 'move' ? e.san : e.type)

test('plays a game with castling, en passant, a double step and mate', () => {
  const { d, show } = rig()
  show(START)
  const line = ['e4', 'a6', 'e5', 'd5', 'exd6', 'a5', 'Nf3', 'a4', 'Bc4', 'a3', 'O-O', 'axb2', 'dxc7', 'bxa1=Q', 'cxd8=Q+', 'Kxd8']
  line.forEach((m, i) => assert.deepEqual(sans(show(after(...line.slice(0, i + 1)))), [m]))
  assert.equal(d.history().length, line.length)
})

test('reads two half moves made without a pause', () => {
  const { show } = rig()
  show(START)
  assert.deepEqual(sans(show(after('e4', 'e5'))), ['e4', 'e5'])
})

test('says that a calm game is not a fast one', () => {
  const { d, show } = rig()
  show(START)
  show(after('e4'), 20000)
  assert.equal(d.fast(), false)
})

test('sets the result on mate', () => {
  const { d, show } = rig()
  show(START)
  const line = ['f3', 'e5', 'g4', 'Qh4#']
  line.forEach((_, i) => show(after(...line.slice(0, i + 1))))
  assert.match(d.pgn(), /\[Result "0-1"\][\s\S]*Qh4# 0-1$/)
})

test('waits while a piece is in the air and while castling is half done', () => {
  const { show } = rig()
  show(START)
  assert.deepEqual(show(START.replace('PPPPPPPP', 'PPPP1PPP')), [])
  assert.deepEqual(sans(show(after('e4'))), ['e4'])
  const b = rig(), line = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']
  line.forEach(m => b.d.play(m))
  b.show(after(...line))
  assert.deepEqual(b.show(after(...line).replace('RNBQK2R', 'RNBQ2KR'), 1200), [])
  assert.deepEqual(sans(b.show(after(...line, 'O-O'))), ['O-O'])
})

test('warns about an illegal turn and never invents the order', () => {
  const { d, show } = rig()
  show(START)
  const blackFirst = 'rnbqkbnr/pppp1ppp/8/4p3/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
  const events = show(blackFirst, 4000)
  assert.deepEqual(sans(events), ['illegal'])
  assert.deepEqual(events[0].squares.sort(), ['e5', 'e7'])
  // Both have moved: the board is known, the order is not
  assert.deepEqual(sans(show(after('e4', 'e5'))), ['gap'])
  assert.deepEqual(d.history().map(m => m.gap), [true])
})

test('leaves a gap and goes on when several moves were missed', () => {
  const { d, show } = rig()
  show(START)
  show(after('e4'))
  const events = show(after('e4', 'e5', 'Nf3', 'Nc6'), 4000)
  assert.deepEqual(sans(events), ['gap'])
  assert.equal(events[0].fen, d.fen())
  assert.equal(d.fen().split(' ').slice(0, 2).join(' '), after('e4', 'e5', 'Nf3', 'Nc6').split(' ').slice(0, 2).join(' '))
  assert.deepEqual(sans(show(after('e4', 'e5', 'Nf3', 'Nc6', 'Bb5'))), ['Bb5'])
  assert.deepEqual(d.history().map(m => m.gap ? 'gap' : m.san), ['e4', 'gap', 'Bb5'])
})

test('undo() of a gap goes back to the game before it and does not jump there again', () => {
  const { d, show } = rig()
  show(START)
  show(after('e4'))
  const board = after('e4', 'e5', 'Nf3', 'Nc6')
  show(board, 4000)
  d.undo()
  assert.deepEqual(d.history().map(m => m.san), ['e4'])
  assert.ok(!sans(show(board, 4000)).includes('gap'))
  d.undo()
  assert.equal(d.history().length, 0)
})

test('jump() before the first frame resumes a game with a gap', () => {
  const { d, show } = rig()
  d.play('e4'); d.jump(after('e4', 'e5', 'Nf3', 'Nc6')); d.play('Bb5')
  assert.deepEqual(show(after('e4', 'e5', 'Nf3', 'Nc6', 'Bb5')), [])
  assert.deepEqual(sans(show(after('e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6'))), ['a6'])
})

test('play() before the first frame resumes a game', () => {
  const { d, show } = rig()
  d.play('e4'); d.play('e5')
  assert.deepEqual(show(after('e4', 'e5')), [])
  assert.deepEqual(sans(show(after('e4', 'e5', 'Nf3'))), ['Nf3'])
  assert.match(d.pgn(), /1\. e4 e5 2\. Nf3/)
})

test('play() during a game takes the next stable board as reference', () => {
  const { d, show } = rig()
  show(START)
  d.play('d4')
  assert.deepEqual(show(after('d4')), [])
  assert.deepEqual(sans(show(after('d4', 'd5'))), ['d5'])
  assert.throws(() => d.play('Ke4'))
})

test('undo() does not repeat the move until the board changes', () => {
  const { d, show } = rig()
  show(START)
  assert.deepEqual(sans(show(after('e4'))), ['e4'])
  d.undo()
  assert.equal(d.fen(), START)
  assert.deepEqual(show(after('e4'), 5000), [])
  assert.deepEqual(show(START), [])
  assert.deepEqual(sans(show(after('e4'))), ['e4'])
})

test('after undo() another move can be detected or chosen', () => {
  const a = rig()
  a.show(START); a.show(after('e4')); a.d.undo()
  a.show(after('e4'))
  assert.deepEqual(sans(a.show(after('d4'))), ['d4'])
  const b = rig()
  b.show(START); b.show(after('e4')); b.d.undo()
  b.d.play('e4')
  assert.deepEqual(b.show(after('e4')), [])
  assert.deepEqual(sans(b.show(after('e4', 'c5'))), ['c5'])
})

test('a rook moved first waits for the king: castling is one move', () => {
  const { show } = rig()
  const line = ['e4', 'e5', 'Nf3', 'Nf6', 'Bc4', 'Bc5']
  show(START)
  line.forEach((m, i) => show(after(...line.slice(0, i + 1))))
  assert.deepEqual(sans(show(after(...line, 'Rf1'), 1500)), [])
  assert.deepEqual(sans(show(after(...line, 'O-O'))), ['O-O'])
})

test('recovers by itself after a passing change that no move explains', () => {
  const { show } = rig()
  show(START)
  const odd = START.replace('8/8/8/8', '8/8/3Q4/8')
  assert.deepEqual(sans(show(odd)), ['illegal'])
  assert.deepEqual(sans(show(START)), [])
  assert.deepEqual(sans(show(after('e4'))), ['e4'])
  assert.deepEqual(sans(show(after('e4', 'e5'))), ['e5'])
})

test('a neighbour pushed inside its square does not hide the move', () => {
  const { show } = rig()
  show(START)
  show(after('e4'))
  show(after('e4', 'e5'))
  const pushed = { e5: [-13, 10] }
  assert.deepEqual(sans(show(after('e4', 'e5', 'd4'), 2500, pushed)), ['d4'])
  assert.deepEqual(sans(show(after('e4', 'e5', 'd4', 'exd4'), 2500)), ['exd4'])
})

test('a captured piece lifted first does not decide who captures', () => {
  const { show } = rig()
  const line = ['e4', 'd5', 'Nc3', 'Nf6']
  show(START)
  line.forEach((m, i) => show(after(...line.slice(0, i + 1))))
  const lifted = after(...line).replace('3p4', '8')
  assert.notEqual(lifted, after(...line))
  assert.ok(!sans(show(lifted)).some(m => m !== 'illegal' && m !== 'ambiguous'))
  assert.deepEqual(sans(show(after(...line, 'Nxd5'))), ['Nxd5'])
})

// A hand that never keeps still over a rectangle of the board [column, row, columns, rows]
function wave(d, fen, [c, r, w, h], from, ms) {
  const out = []
  for (let t = from; t < from + ms; t += 125) {
    const px = draw(fen), shift = (t / 125) % 4 * 25
    for (let y = M + r * Q; y < M + (r + h) * Q; y++) for (let x = M + c * Q; x < M + (c + w) * Q; x++) {
      const o = (y * SIZE + x) * 4, v = (x + y + shift) % 100 < 50 ? 0 : 50
      px[o] = 200 - v; px[o + 1] = 120 - v; px[o + 2] = 130 - v
    }
    out.push(...d.push(px, t).filter(isNews))
  }
  return out
}

test('follows the game while a hand never leaves the board', () => {
  const { d, show } = rig()
  show(START)
  const line = ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']
  line.forEach((_, i) => wave(d, after(...line.slice(0, i + 1)), [0, 3, 2, 3], 2500 + i * 5000, 5000))
  assert.deepEqual(sans(d.history().map(m => ({ type: 'move', ...m }))), line)
  assert.equal(d.fast(), true)
})

test('asks when a hand hides which piece moved, and goes on with the answer', () => {
  const { d, show } = rig()
  show(START); show(after('d4')); show(after('d4', 'c6')); show(after('d4', 'c6', 'c4'))
  const out = wave(d, after('d4', 'c6', 'c4', 'Qa5+'), [0, 0, 4, 2], 10000, 20000)
  assert.deepEqual(sans(out), ['ambiguous'])
  assert.deepEqual(out[0].options.toSorted(), ['Qa5+', 'a5'])
  d.play('Qa5+')
  assert.deepEqual(sans(wave(d, after('d4', 'c6', 'c4', 'Qa5+', 'Nc3'), [0, 0, 4, 2], 30000, 8000)), ['Nc3'])
})

test('tells which moves cannot be trusted when the board stops matching the game', () => {
  const { d } = rig()
  const see = (fen, from, to) => { const out = []; for (let t = from; t < to; t += 125) out.push(...d.push(draw(fen), t)); return out.filter(e => e.type === 'mismatch') }
  assert.deepEqual([see(START, 0, 2500), see(after('e4'), 2500, 5000), see(after('e4', 'e5'), 5000, 7500)].flat(), [])
  d.play('Nf3') // it was never played
  const [first] = see(after('e4', 'e5'), 7500, 15000)
  assert.equal(first?.ply, 2)
})

test('missed moves typed while the hand of the next one comes in do not lose it', () => {
  const { d, show } = rig()
  show(START); show(after('d4')); show(after('d4', 'd5'))
  // A capture that was never on the board alone, and a piece on a square never seen empty since
  const typed = ['c4', 'dxc4', 'Nc3'], board = after('d4', 'd5', ...typed)
  assert.deepEqual(sans(show(board, 4000)), ['gap'])
  d.undo()
  d.play(typed[0]); d.play(typed[1])
  show(board, 1000)
  wave(d, board, [0, 0, 2, 2], 12500, 250)
  d.play(typed[2])
  const next = after('d4', 'd5', ...typed, 'Nf6')
  wave(d, next, [0, 0, 2, 2], 12750, 500)
  for (let t = 13250; t < 16000; t += 125) d.push(draw(next), t)
  assert.deepEqual(d.history().map(m => m.san), ['d4', 'd5', ...typed, 'Nf6'])
})

test('a typed move counts as seen though its pawn was hardly visible on the square it left', t => {
  t.after(() => { light = [225, 220, 205] })
  light = [230, 190, 120] // almost like the white pieces
  const { d, show } = rig()
  show(START)
  const line = ['e4', 'c5', 'Nf3']
  line.forEach((_, i) => show(after(...line.slice(0, i + 1))))
  const typed = ['e6', 'e5', 'Nc6', 'c3'], next = after(...line, ...typed, 'f6')
  assert.deepEqual(sans(show(after(...line, ...typed), 4000)), ['gap'])
  d.undo()
  typed.forEach(m => d.play(m))
  wave(d, next, [4, 0, 3, 2], 14000, 500)
  for (let t = 14500; t < 17500; t += 125) d.push(draw(next), t)
  assert.deepEqual(d.history().map(m => m.san), [...line, ...typed, 'f6'])
})

test('finds the same legal moves as chess.js', () => {
  const list = moves => moves.filter(m => !m.promotion || m.promotion === 'q').map(m => m.from + m.to + ' ' + m.after.split(' ')[0]).sort()
  let pick = 7
  for (let game = 0; game < 4; game++) {
    const chess = new Chess()
    for (let ply = 0; ply < 120 && !chess.isGameOver(); ply++) {
      const pieces = chess.board().flat(), legal = chess.moves({ verbose: true })
      const found = movesOf(rootGame(chess.fen(), pieces, pieces.map(p => p ? p.color + p.type : ''))).map(g => g.move)
      assert.deepEqual(list(found), list(legal), chess.fen())
      pick = pick * 16807 % 2147483647
      chess.move(legal[pick % legal.length])
    }
  }
})
