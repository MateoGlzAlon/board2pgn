import { Chess } from 'chess.js'

// An entry of `moves` is a move { san, from, to, t } or a gap { gap: true, fen, t }: moves were missed and the game goes on from `fen`.
export function chessAt(moves, ply = moves.length) {
  const chess = new Chess()
  for (const { gap, fen, san } of moves.slice(0, ply)) gap ? chess.load(fen) : chess.move(san)
  return chess
}

// The same game with another move after the first `ply`. The later moves stay up to the first that cannot be played any more.
export function replaceMove(moves, ply, san) {
  const old = chessAt(moves, ply + 1), chess = chessAt(moves, ply)
  const { from, to } = chess.move(san)
  const kept = [...moves.slice(0, ply), { ...moves[ply], san, from, to }]
  for (const m of moves.slice(ply + 1)) {
    if (m.gap) { old.load(m.fen); chess.load(m.fen); kept.push(m); continue }
    const { from, to, promotion } = old.move(m.san)
    try { kept.push({ ...m, san: chess.move({ from, to, promotion }).san }) } catch { break } // the text can change: Nd2, Nbd2
  }
  return kept
}

// Full moves started, also the missed ones.
export const moveCount = chess => chess.moveNumber() - (chess.turn() === 'w' ? 1 : 0)

// A PGN game cannot skip moves, so each gap starts another game from its position. Only the last one has the result.
export function buildPgn({ moves, white, black, result, date }) {
  const ends = moves.flatMap((m, i) => m.gap && i && !moves[i - 1].gap ? [i] : [])
  return [...ends.map(end => pgnOf(chessAt(moves, end), { white, black, result: '*', date })), pgnOf(chessAt(moves), { white, black, result, date })].join('\n')
}

function pgnOf(chess, { white, black, result, date }) {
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

const KEY = 'board2pgn'

export const newGame = () => ({ moves: [], white: '', black: '', result: '*', date: new Date().toLocaleDateString('sv') })

export function loadGame() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY))
    chessAt(saved.moves) // throws if damaged
    return saved
  } catch { return newGame() }
}

// The app was called digichess: what it saved then gets the new name.
export function renameSaved() {
  try {
    for (const end of ['', '-deprovisioned']) {
      const old = localStorage.getItem('digichess' + end)
      if (old === null) continue
      if (localStorage.getItem(KEY + end) === null) localStorage.setItem(KEY + end, old)
      localStorage.removeItem('digichess' + end)
    }
  } catch { /* this browser does not save anything */ }
}

// Each `make deprovision` leaves another id: the first visit after it deletes the game saved before.
export function forgetOldGame(id) {
  try {
    if (!id || localStorage.getItem(KEY + '-deprovisioned') === id) return
    localStorage.removeItem(KEY)
    localStorage.setItem(KEY + '-deprovisioned', id)
  } catch { /* this browser does not save anything */ }
}

export function saveGame(game) {
  if (game.moves.length) localStorage.setItem(KEY, JSON.stringify(game))
  else localStorage.removeItem(KEY)
}
