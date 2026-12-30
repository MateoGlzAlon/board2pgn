import { Chess } from 'chess.js'
import { chessAt } from '../game/game.js'

// A whole game in the address: version, date, result, both names, one byte per move and a checksum.
const VERSION = 1
const RESULTS = ['*', '1-0', '0-1', '1/2-1/2']
const GAP = 255 // no position has so many legal moves
const NAME = 40
const MAX = 900 // bytes, so that every link fits in a QR code. The longest tournament game has 538 moves

// What goes after `#game=`. It throws a RangeError if the game is too long for a link.
export function gameToHash({ moves, white, black, result, date }) {
  const bytes = [VERSION, ...dateBytes(date), Math.max(0, RESULTS.indexOf(result)), ...text(cut(white)), ...text(cut(black))]
  const chess = chessAt([])
  for (const { gap, fen, san } of moves) {
    if (gap) { chess.load(fen); bytes.push(GAP, ...text(fen)); continue }
    const legal = legalMoves(chess)
    const { from, to, promotion = '' } = chess.move(san)
    bytes.push(legal.indexOf(from + to + promotion))
  }
  bytes.push(...checksum(bytes))
  if (bytes.length > MAX) throw new RangeError('The game is too long for a link')
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

// The game of a link, with or without `#game=`, or null if it is damaged. Anybody can write a link, so nothing in it is trusted.
export function gameFromHash(hash) {
  try {
    const code = hash.replace(/^#?game=/, '')
    if (code.length > MAX * 4 / 3 + 1) return null
    const bytes = Uint8Array.from(atob(code.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))
    const body = bytes.subarray(0, -2)
    if (body[0] !== VERSION || checksum(body).some((byte, i) => byte !== bytes[body.length + i])) return null
    return read(body)
  } catch { return null }
}

function read(bytes) {
  let at = 5
  const string = () => {
    const start = at + 1
    at = start + bytes[at]
    if (!(at <= bytes.length)) throw new RangeError('The link is cut')
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(start, at))
  }
  const date = dateOf(bytes), result = RESULTS[bytes[4]]
  if (!result) return null
  const white = cut(string()), black = cut(string())
  const moves = [], chess = new Chess()
  while (at < bytes.length) {
    const byte = bytes[at]
    if (byte === GAP) {
      at++
      const fen = string()
      chess.load(fen)
      moves.push({ gap: true, fen })
      continue
    }
    const move = legalMoves(chess)[byte]
    const { san, from, to } = chess.move({ from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] })
    moves.push({ san, from, to })
    at++
  }
  return { moves, white, black, result, date }
}

// Sorted here, so that old links still work if chess.js lists the moves in another order.
const legalMoves = chess => chess.moves({ verbose: true }).map(({ from, to, promotion = '' }) => from + to + promotion).sort()

// Imported games can have no date, or 1972-07-??: what is not known is 0.
function dateBytes(date) {
  const [, year = 0, month, day] = /^(\d{4})-(\d\d|\?\?)-(\d\d|\?\?)$/.exec(date) ?? []
  const all = year << 9 | (month | 0) << 5 | (day | 0)
  return [all >> 16, all >> 8 & 255, all & 255]
}

function dateOf(bytes) {
  const all = bytes[1] << 16 | bytes[2] << 8 | bytes[3], two = n => n ? String(n).padStart(2, '0') : '??'
  const year = all >> 9, month = all >> 5 & 15, day = all & 31
  if (year > 9999 || month > 12) throw new RangeError('Not a date')
  return year ? `${String(year).padStart(4, '0')}-${two(month)}-${two(day)}` : ''
}

const cut = name => [...(name ?? '')].slice(0, NAME).join('')

function text(string) {
  const bytes = new TextEncoder().encode(string)
  return [bytes.length, ...bytes]
}

// FNV-1a, folded to two bytes: it notices a cut link.
function checksum(bytes) {
  let sum = 0x811c9dc5
  for (const byte of bytes) sum = Math.imul(sum ^ byte, 0x01000193)
  sum ^= sum >>> 16
  return [sum >> 8 & 255, sum & 255]
}
