import { Chess } from 'chess.js'

const FILES = 'abcdefgh'
export const name = s => FILES[s % 8] + (8 - (s >> 3))
export const index = n => FILES.indexOf(n[0]) + (8 - n[1]) * 8

// --- Legal moves for the guessed games, in the order of chess.js, which also writes the notation of every move and is slow ---
export const PIECES = { '': null }
for (const color of 'wb') for (const type of 'pnbrqk') PIECES[color + type] = { type, color }
const DIRS = { n: [[-2, -1], [-1, -2], [1, -2], [2, -1], [2, 1], [1, 2], [-1, 2], [-2, 1]], b: [[-1, -1], [1, -1], [1, 1], [-1, 1]], r: [[0, -1], [1, 0], [0, 1], [-1, 0]],
  k: [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]] }
DIRS.q = DIRS.k
// RAYS[type][square]: for each direction, the squares a piece goes through
const RAYS = Object.fromEntries(Object.entries(DIRS).map(([type, dirs]) => [type, Array.from({ length: 64 }, (_, s) => dirs.map(([dx, dy]) => {
  const ray = []
  for (let x = s % 8 + dx, y = (s >> 3) + dy; x >= 0 && x < 8 && y >= 0 && y < 8; x += dx, y += dy) { ray.push(y * 8 + x); if (type === 'n' || type === 'k') break }
  return ray
}))]))
function attacked(code, s, by) {
  for (const ray of RAYS.n[s]) if (ray.length && code[ray[0]] === by + 'n') return true
  for (let d = 0; d < 8; d++) {
    const ray = RAYS.q[s][d]
    for (let i = 0; i < ray.length; i++) {
      const c = code[ray[i]]
      if (!c) continue
      if (c[0] === by) {
        const type = c[1], straight = d % 2 === 1
        if (type === 'q' || type === (straight ? 'r' : 'b') || i === 0 && (type === 'k' || type === 'p' && !straight && (by === 'w' ? d === 4 || d === 6 : d < 3))) return true
      }
      break
    }
  }
  return false
}
// Castling rights lost when something leaves or reaches a corner or the king moves
const RIGHTS = { 63: 'K', 56: 'Q', 60: 'KQ', 7: 'k', 0: 'q', 4: 'kq' }
class Game {
  constructor(parent, from, to, squares, codes, ep) {
    Object.assign(this, { parent, from, to, squares, codes, ep, turn: parent.turn === 'w' ? 'b' : 'w', rights: parent.rights })
    for (const s of [from, to]) if (this.rights && RIGHTS[s]) for (const c of RIGHTS[s]) this.rights = this.rights.replace(c, '')
  }
  get code() {
    if (!this.ownCode) { this.ownCode = this.parent.code.slice(); this.squares.forEach((s, i) => { this.ownCode[s] = this.codes[i] }) }
    return this.ownCode
  }
  get pieces() { return this.ownPieces ??= this.code.map(c => PIECES[c]) }
  get place() { return this.ownPlace ??= this.code.join() + this.turn }
  // Notation, only when somebody asks
  get move() { return this.ownMove ??= new Chess(this.parent.fen).move({ from: name(this.from), to: name(this.to), promotion: 'q' }) }
  get fen() { return this.move.after }
}
// `only`: just the moves that land on this square
// `fits`: asked before each move with the squares it changes; false leaves it out
export function movesOf(g, only = -1, fits) {
  const { code, turn: us, rights, ep } = g, them = us === 'w' ? 'b' : 'w', out = [], board = code.slice()
  let king = code.indexOf(us + 'k')
  const add = (from, to, squares, codes, ep = -1) => {
    if (only >= 0 && to !== only || fits && !fits(squares, codes)) return
    for (let i = 0; i < squares.length; i++) board[squares[i]] = codes[i]
    if (!attacked(board, from === king ? to : king, them)) {
      // Squares in order: the evidence is added up in that order
      const order = squares.map((_, i) => i).sort((a, b) => squares[a] - squares[b])
      out.push(new Game(g, from, to, order.map(i => squares[i]), order.map(i => codes[i]), ep))
    }
    for (const s of squares) board[s] = code[s]
  }
  for (let s = 0; s < 64; s++) {
    const c = code[s]
    if (!c || c[0] !== us) continue
    if (c[1] === 'p') {
      const up = us === 'w' ? -8 : 8, x = s % 8, y = s >> 3, put = y + up / 8 === (us === 'w' ? 0 : 7) ? us + 'q' : c
      if (!code[s + up]) {
        add(s, s + up, [s, s + up], ['', put])
        if (y === (us === 'w' ? 6 : 1) && !code[s + 2 * up]) add(s, s + 2 * up, [s, s + 2 * up], ['', c], s + up)
      }
      for (const dx of us === 'w' ? [-1, 1] : [1, -1]) {
        if (x + dx < 0 || x + dx > 7) continue
        const to = s + up + dx
        if (code[to] && code[to][0] === them) add(s, to, [s, to], ['', put])
        else if (to === ep) add(s, to, [s, to, s + dx], ['', c, ''])
      }
    } else for (const ray of RAYS[c[1]][s]) for (const to of ray) {
      if (code[to] && code[to][0] === us) break
      add(s, to, [s, to], ['', c])
      if (code[to]) break
    }
  }
  const safe = s => !attacked(code, s, them)
  if (rights.includes(us === 'w' ? 'K' : 'k') && !code[king + 1] && !code[king + 2] && safe(king) && safe(king + 1)) add(king, king + 2, [king, king + 1, king + 2, king + 3], ['', us + 'r', us + 'k', ''])
  if (rights.includes(us === 'w' ? 'Q' : 'q') && !code[king - 1] && !code[king - 2] && !code[king - 3] && safe(king) && safe(king - 1)) add(king, king - 2, [king, king - 1, king - 2, king - 4], ['', us + 'r', us + 'k', ''])
  return out
}
export function rootGame(fen, pieces, code) {
  const [, turn, rights, ep] = fen.split(' ')
  return { fen, pieces, code, turn, rights: rights.replace('-', ''), ep: ep === '-' ? -1 : index(ep), place: code.join() + turn, score: 0, fit: 0, prior: 0 }
}
