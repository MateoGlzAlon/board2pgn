// Stand-in for src/reader.js: same API, but follows a timed script instead of looking at the picture.
// Only used with `vite --mode fake`. After resuming a game it just plays the first legal move.
import { chessAt } from '../src/game.js'

const SCRIPT = [ // [second, event]
  [1, { type: 'move', san: 'e4' }],
  [2, { type: 'move', san: 'e5' }],
  [3, { type: 'move', san: 'Nf3' }],
  [4, { type: 'ambiguous', options: ['Nc6', 'Nf6'] }],
  [5, { type: 'illegal', squares: ['f1', 'b5'] }],
]

// Used when the first picture is blue.
const GAP_SCRIPT = [
  [1, { type: 'move', san: 'e4' }],
  [2, { type: 'move', san: 'e5' }],
  [3, { type: 'gap', fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/2P2N2/PP1P1PPP/RNBQK2R b KQkq - 0 4' }],
  [4, { type: 'move', san: 'Nf6' }],
  [6, { type: 'move', san: 'd3' }],
]

// Used when the first picture is green: the last move is in doubt at second 4, and every try finds another one.
const DOUBTED = [
  [1, { type: 'move', san: 'e4' }],
  [2, { type: 'move', san: 'e5' }],
  [3, { type: 'move', san: 'Nf3' }],
  [4, { type: 'mismatch', ply: 2 }],
  [5, { type: 'move', san: 'Nc6' }],
]
const FOUND = [
  [2, { type: 'move', san: 'e5' }],
  [3, { type: 'move', san: 'Nc3' }],
  [4, { type: 'move', san: 'Nf6' }],
  [6.8, { type: 'move', san: 'd3' }],
]
// In red the board stops matching at second 3 and no try helps. In magenta every try breaks.
const STUCK = [
  [1, { type: 'move', san: 'e4' }],
  [2, { type: 'move', san: 'e5' }],
  [3, { type: 'mismatch', ply: 1 }],
  [10, { type: 'move', san: 'Nf3' }],
]

export function createDetector({ width, height, corners, attempt = 0 }) {
  const entries = [] // moves and gaps, as in history()
  let chess = chessAt(entries)
  let script = [...SCRIPT]
  const log = globalThis.fakeLog = { width, height, corners, frames: [], attempt }
  let state = null
  let pending = false
  const move = (san, t) => {
    const m = chess.move(san)
    entries.push({ san: m.san, from: m.from, to: m.to, t })
    pending = false
    return { type: 'move', san: m.san, from: m.from, to: m.to, fen: chess.fen(), t }
  }
  const jump = (fen, t) => {
    chess.load(fen)
    entries.push({ gap: true, fen, t })
    pending = false
    return { type: 'gap', fen, t }
  }
  return {
    push(rgba, t) {
      if (!log.frames.length) {
        const middle = (width * (height >> 1) + (width >> 1)) * 4
        const magenta = rgba[middle] > rgba[middle + 1] + 100 && rgba[middle + 2] > rgba[middle + 1] + 100
        if (magenta && attempt) throw new Error('broken try')
        const colour = magenta ? 'red' : rgba[middle + 1] > rgba[middle] + 100 ? 'green' : rgba[middle] > rgba[middle + 1] + 100 && rgba[middle] > rgba[middle + 2] + 100 ? 'red' : null
        const [first, again] = colour === 'green' ? [DOUBTED, FOUND] : [STUCK, [[3, { type: 'mismatch', ply: 0 }]]]
        if (attempt) script = [...again]
        else if (colour && !entries.length) script = [...first]
        else if (entries.length) script = [[1, { type: 'move', san: chess.moves()[0] }]]
        else if (rgba[middle + 2] > rgba[middle] + 100) script = [...GAP_SCRIPT]
      }
      if (rgba.length !== width * height * 4) throw new Error('wrong frame size')
      log.frames.push([t, rgba[(width * (height >> 1) + (width >> 1)) * 4]])
      const events = []
      const covered = log.frames.at(-1)[1] > 245 // a white picture stands for a hand
      const next = covered || script[0] && script[0][0] * 1000 - t < 400 ? 'moving' : 'stable'
      if (next !== state) events.push({ type: 'state', state: state = next, t })
      while (!pending && script[0]?.[0] * 1000 <= t) {
        const [, e] = script.shift()
        if (e.type === 'move') { if (chess.moves().includes(e.san)) events.push(move(e.san, t)) } // not after another move made by hand
        else if (e.type === 'gap') events.push(jump(e.fen, t))
        else { pending = e.type === 'ambiguous'; events.push({ ...e, t }) }
      }
      return events
    },
    undo() { entries.pop(); chess = chessAt(entries); pending = false },
    play(san) { move(san, log.frames.at(-1)?.[0] ?? 0) },
    jump(fen) { jump(fen, log.frames.at(-1)?.[0] ?? 0) },
    fast: () => false,
    corners: () => corners,
    fen: () => chess.fen(),
    pgn: () => chess.pgn(),
    history: () => entries.map(e => ({ ...e })),
  }
}
