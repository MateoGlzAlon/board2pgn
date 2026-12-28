import { Chess } from 'chess.js'

export function chessAt(moves, ply = moves.length) {
  const chess = new Chess()
  for (const { san } of moves.slice(0, ply)) chess.move(san)
  return chess
}

export function buildPgn({ moves, white, black, result, date }) {
  const chess = chessAt(moves)
  const clean = name => name?.replace(/["\\\r\n]/g, ' ').trim() || '?'
  if (result === '*' && chess.isCheckmate()) result = chess.turn() === 'w' ? '0-1' : '1-0'
  if (result === '*' && (chess.isStalemate() || chess.isInsufficientMaterial())) result = '1/2-1/2'
  chess.setHeader('Date', date.replaceAll('-', '.'))
  chess.setHeader('White', clean(white))
  chess.setHeader('Black', clean(black))
  chess.setHeader('Result', result)
  return chess.pgn({ maxWidth: 80 }) + '\n'
}

export const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }
export const SIDES = { w: 'White', b: 'Black' }

export function turnText(chess) {
  if (chess.isCheckmate()) return `Checkmate, ${SIDES[chess.turn() === 'w' ? 'b' : 'w']} wins`
  if (chess.isStalemate()) return 'Draw by stalemate'
  if (chess.isInsufficientMaterial()) return 'Draw, not enough pieces'
  return `${SIDES[chess.turn()]} to move${chess.isCheck() ? ', in check' : ''}`
}

const KEY = 'digichess'

export const newGame = () => ({ moves: [], white: '', black: '', result: '*', date: new Date().toLocaleDateString('sv') })

export function loadGame() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY))
    chessAt(saved.moves) // throws if damaged
    return saved
  } catch { return newGame() }
}

export function saveGame(game) {
  if (game.moves.length) localStorage.setItem(KEY, JSON.stringify(game))
  else localStorage.removeItem(KEY)
}
