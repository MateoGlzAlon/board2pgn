// Stand-in for src/detector.js: same API, but follows a timed script instead of looking at the picture.
// Only used with `vite --mode fake`. After resuming a game it just plays the first legal move.
import { Chess } from 'chess.js'

const SCRIPT = [ // [second, event]
  [1, { type: 'move', san: 'e4' }],
  [2, { type: 'move', san: 'e5' }],
  [3, { type: 'move', san: 'Nf3' }],
  [4, { type: 'ambiguous', options: ['Nc6', 'Nf6'] }],
  [5, { type: 'illegal', squares: ['f1', 'b5'] }],
]

export function createDetector({ width, height, corners }) {
  const chess = new Chess()
  const times = []
  let script = [...SCRIPT]
  const log = globalThis.fakeLog = { width, height, corners, frames: [] }
  let state = null
  let pending = false
  const move = (san, t) => {
    const m = chess.move(san)
    times.push(t)
    pending = false
    return { type: 'move', san: m.san, from: m.from, to: m.to, fen: chess.fen(), t }
  }
  return {
    push(rgba, t) {
      if (!log.frames.length && times.length) script = [[1, { type: 'move', san: chess.moves()[0] }]]
      if (rgba.length !== width * height * 4) throw new Error('wrong frame size')
      log.frames.push([t, rgba[(width * (height >> 1) + (width >> 1)) * 4]])
      const events = []
      const covered = log.frames.at(-1)[1] > 245 // a white picture stands for a hand
      const next = covered || script[0] && script[0][0] * 1000 - t < 400 ? 'moving' : 'stable'
      if (next !== state) events.push({ type: 'state', state: state = next, t })
      while (!pending && script[0]?.[0] * 1000 <= t) {
        const [, e] = script.shift()
        if (e.type === 'move') events.push(move(e.san, t))
        else { pending = e.type === 'ambiguous'; events.push({ ...e, t }) }
      }
      return events
    },
    undo() { chess.undo(); times.pop(); pending = false },
    play(san) { move(san, log.frames.at(-1)?.[0] ?? 0) },
    fen: () => chess.fen(),
    pgn: () => chess.pgn(),
    history: () => chess.history({ verbose: true }).map(({ san, from, to }, i) => ({ san, from, to, t: times[i] })),
  }
}
