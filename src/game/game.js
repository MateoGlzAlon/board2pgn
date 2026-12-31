import { Chess } from 'chess.js'
import { dropGame, isPlayable, keepGames, LIBRARY } from './library.js'

// An entry of `moves` is a move { san, from, to, t, note } or a gap { gap: true, fen, t }: moves were missed and the game goes on from `fen`.
// With `notes`, it also has the notes of the moves, for the PGN.
export function chessAt(moves, ply = moves.length, notes = false) {
  const chess = new Chess()
  for (const { gap, fen, san, note } of moves.slice(0, ply)) {
    gap ? chess.load(fen) : chess.move(san)
    if (notes && note?.trim()) chess.setComment(note.replace(/[{}\s]+/g, ' ').trim())
  }
  return chess
}

// The same game with another move after the first `ply`. The later moves stay up to the first that cannot be played any more.
export function replaceMove(moves, ply, san) {
  const old = chessAt(moves, ply + 1), chess = chessAt(moves, ply)
  const { from, to } = chess.move(san)
  const { doubt, sure, note, ...before } = moves[ply]
  const kept = [...moves.slice(0, ply), { ...before, san, from, to }]
  for (const m of moves.slice(ply + 1)) {
    if (m.gap) { old.load(m.fen); chess.load(m.fen); kept.push(m); continue }
    const { from, to, promotion } = old.move(m.san)
    try { kept.push({ ...m, san: chess.move({ from, to, promotion }).san }) } catch { break } // the text can change: Nd2, Nbd2
  }
  return kept
}

// The moves that the detector is not sure about and nobody has checked yet, as the number of moves up to each one.
export const toCheck = moves => moves.flatMap((m, i) => m.doubt && !m.sure ? [i + 1] : [])

// Full moves started, also the missed ones.
export const moveCount = chess => chess.moveNumber() - (chess.turn() === 'w' ? 1 : 0)

// A PGN game cannot skip moves, so each gap starts another game from its position. Only the last one has the result.
// The tag Continues lets gamesFromPgn join them again; other programs ignore it.
export function buildPgn({ moves, result, ...details }) {
  const ends = moves.flatMap((m, i) => m.gap && i && !moves[i - 1].gap ? [i] : [])
  return [...ends, moves.length].map((end, i) => pgnOf(chessAt(moves, end, true), { ...details, result: end < moves.length ? '*' : result }, i > 0)).join('\n')
}

function pgnOf(chess, { white, black, whiteElo, blackElo, result, date }, continues) {
  const clean = name => name?.replace(/["\\\r\n]/g, ' ').trim() || '?'
  chess.setHeader('Date', date?.replaceAll('-', '.') || null) // null: ????.??.??
  chess.setHeader('White', clean(white))
  chess.setHeader('Black', clean(black))
  chess.setHeader('Result', resultOf(chess, result))
  chess.setHeader('WhiteElo', whiteElo || null) // null: no tag
  chess.setHeader('BlackElo', blackElo || null)
  if (continues) chess.setHeader('Continues', '1')
  return chess.pgn({ maxWidth: 80 }) + '\n'
}

// The position decides when the players have not set a result.
export function resultOf(chess, result) {
  if (result !== '*') return result
  if (chess.isCheckmate()) return chess.turn() === 'w' ? '0-1' : '1-0'
  return chess.isStalemate() || chess.isInsufficientMaterial() ? '1/2-1/2' : '*'
}

export const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }
export const SIDES = { w: 'White', b: 'Black' }

export function turnText(chess) {
  if (chess.isCheckmate()) return `Checkmate, ${SIDES[chess.turn() === 'w' ? 'b' : 'w']} wins`
  if (chess.isStalemate()) return 'Draw by stalemate'
  if (chess.isInsufficientMaterial()) return 'Draw, not enough pieces'
  return `${SIDES[chess.turn()]} to move${chess.isCheck() ? ', in check' : ''}`
}

const WORTH = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 }

// Who has more material and by how much, such as "White +3", or nothing if it is even.
export function materialText(chess) {
  const sum = chess.board().flat().reduce((n, piece) => n + (piece ? WORTH[piece.type] * (piece.color === 'w' ? 1 : -1) : 0), 0)
  return sum ? `${SIDES[sum > 0 ? 'w' : 'b']} +${Math.abs(sum)}` : ''
}

// The analysis page of Chess.com, which reads the PGN from its address. The notes stay here. It takes one game, so not one with a gap.
export const analysisUrl = game => game.moves.some(m => m.gap) ? null : 'https://www.chess.com/analysis?pgn=' + encodeURIComponent(buildPgn({ ...game, moves: game.moves.map(({ note, ...m }) => m) }))

// The pieces that each side has taken, the most valuable first: { w: ['q', 'p'], b: [] }. A promoted pawn counts as a pawn.
export function takenPieces(chess) {
  const left = { w: { p: 8, n: 2, b: 2, r: 2, q: 1 }, b: { p: 8, n: 2, b: 2, r: 2, q: 1 } }
  for (const piece of chess.board().flat()) if (piece && piece.type !== 'k') left[piece.color][piece.type]--
  const taken = color => {
    const gone = left[color]
    for (const type of 'nbrq') if (gone[type] < 0) { gone.p += gone[type]; gone[type] = 0 }
    return [...'qrbnp'].flatMap(type => Array(Math.max(0, gone[type])).fill(type))
  }
  return { w: taken('b'), b: taken('w') }
}

const KEY = 'board2pgn'

// Not crypto.randomUUID, which is missing on http pages.
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), n => n.toString(16).padStart(2, '0')).join('')

export const newGame = () => ({ id: newId(), moves: [], white: '', black: '', whiteElo: '', blackElo: '', result: '*', date: new Date().toLocaleDateString('sv') })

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

// Each `make deprovision` leaves another id: the first visit after it deletes the games saved before.
export function forgetOldGame(id) {
  try {
    if (!id || localStorage.getItem(KEY + '-deprovisioned') === id) return
    localStorage.removeItem(KEY)
    localStorage.removeItem(LIBRARY)
    localStorage.setItem(KEY + '-deprovisioned', id)
  } catch { /* this browser does not save anything */ }
}

// Makes it the current game. Another one that was there goes to the library first, so an error never loses any of them.
// A game with no moves only removes itself: with two tabs open, the saved game can be the one of the other tab.
export function saveGame(game) {
  const old = readCurrent()
  if (!game.moves.length) {
    if (old && old.id === game.id) localStorage.removeItem(KEY)
    return
  }
  if (old && old.id === game.id) return localStorage.setItem(KEY, JSON.stringify(game))
  const library = localStorage.getItem(LIBRARY)
  if (old && isPlayable(old)) keepGames([old])
  try { localStorage.setItem(KEY, JSON.stringify(game)) } catch (e) {
    if (library === null) localStorage.removeItem(LIBRARY)
    else localStorage.setItem(LIBRARY, library)
    throw e
  }
  dropGame(game.id)
}

export function readCurrent() {
  try { return JSON.parse(localStorage.getItem(KEY)) } catch { return null }
}

export const removeCurrent = () => localStorage.removeItem(KEY)
