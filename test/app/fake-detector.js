// Stand-in for src/model/detector.js: same interface, but follows a timed script instead of looking at the picture.
// Only used with `vite --mode fake`. After resuming a game it just plays the first legal move.
import { chessAt } from '../../src/game/game.js'

const SCRIPT = [[1, 'e4'], [2, 'e5'], [3, 'Nf3'], [4, 'Nc6'], [4.5, 'doubt'], [5, 'lost']] // [second, move or event]; doubt: about Nf3

export function createDetector({ width, height, corners }) {
  const entries = [] // moves and gaps, as in history()
  let chess = chessAt(entries)
  let script = [...SCRIPT]
  let state = null
  const log = globalThis.fakeLog = { corners, frames: [] }
  const move = (san, t) => {
    const m = chess.move(san)
    entries.push({ san: m.san, from: m.from, to: m.to, t })
  }
  const now = () => log.frames.at(-1)?.[0] ?? 0
  return {
    push(rgba, t) {
      if (!log.frames.length && entries.length) script = [[1, chess.moves()[0]]]
      if (rgba.length !== width * height * 4) throw new Error('wrong frame size')
      log.frames.push([t, rgba[(width * (height >> 1) + (width >> 1)) * 4]])
      const events = []
      const covered = log.frames.at(-1)[1] > 245 // a white picture stands for a hand
      const next = covered || script[0] && script[0][0] * 1000 - t < 400 ? 'moving' : 'stable'
      if (next !== state) events.push({ type: 'state', state: state = next, t })
      while (script[0]?.[0] * 1000 <= t) {
        const [, what] = script.shift()
        if (what === 'lost') events.push({ type: 'lost', t })
        else if (what === 'doubt') { if (entries[2]?.san === 'Nf3') { entries[2].doubt = true; events.push({ type: 'doubt', t }) } }
        else if (chess.moves().includes(what)) { move(what, t); events.push({ type: 'move', t }) } // not after another move made by hand
      }
      return events
    },
    undo() { entries.pop(); chess = chessAt(entries) },
    play: (san, doubt) => { move(san, now()); if (doubt) entries.at(-1).doubt = true },
    jump(fen) { chess.load(fen); entries.push({ gap: true, fen, t: now() }) },
    corners: () => corners,
    history: () => entries.map(e => ({ ...e })),
  }
}
