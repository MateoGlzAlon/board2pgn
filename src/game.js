import { Chess } from 'chess.js'

export function chessAt(moves, ply = moves.length) {
  const chess = new Chess()
  for (const { san } of moves.slice(0, ply)) chess.move(san)
  return chess
}

const LETTERS = { K: 'R', Q: 'D', R: 'T', B: 'A', N: 'C' }
export const spanish = san => san.replace(/[KQRBN]/g, l => LETTERS[l])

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

const KEY = 'digichess'

export const newGame = () => ({ moves: [], white: '', black: '', result: '*', date: new Date().toLocaleDateString('sv') })

export function loadGame() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY))
    chessAt(saved.moves) // lanza si está dañada
    return saved
  } catch { return newGame() }
}

export function saveGame(game) {
  if (game.moves.length) localStorage.setItem(KEY, JSON.stringify(game))
  else localStorage.removeItem(KEY)
}
