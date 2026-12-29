// Finds the moves with the trained model: it reads the 64 squares of each picture, and the search keeps the game that explains them best.
import { kind, search } from '../model/search.mjs'
import { chessAt } from './game.js'
import { index, name } from './rules.js'
import { boardReader, follow } from './squares.js'

const HIDDEN = 0.5 // a square covered more than this says nothing
const HANDS = 16 // covered squares that mean that the board cannot be seen
const WRONG = 8 // more squares than this that do not match are not a mistake of the model
const LOST = 10000 // ms not matching before saying so
const AGAIN = 1000 // ms seeing the board without the moves that were undone, before they may be found again

// The same interface as createDetector() of detector.js, but push() is async.
// corners() changes when the board slides on the table. run: another model, for the tests.
export async function createDetector({ width, height, corners, run }) {
  run ??= await (await import('./model.js')).loadModel()
  let view = boardReader(corners, width, height)
  let given = [], undone = [] // the moves before the search, and first moves that it must not find again
  let game, best, found, state, since, told, without

  function restart(moves, banned = []) {
    given = moves; undone = banned; found = []; since = without = null; told = false
    game = search(chessAt(given).fen(), undone)
    best = game.best()
  }
  restart([])
  const history = () => [...given, ...found].map(m => ({ ...m }))
  let last = 0

  async function push(rgba, t) {
    last = t
    const now = follow(rgba, width, height, corners)
    if (now !== corners) { corners = now; view = boardReader(corners, width, height) }
    const y = await run(view.board(rgba), view.lean), p = [], cov = []
    for (let s = 0; s < 64; s++) {
      const e = [0, 1, 2].map(k => y[k * 64 + s]), top = Math.max(...e), v = e.map(x => Math.exp(x - top)), sum = v[0] + v[1] + v[2]
      p.push(v.map(x => x / sum)); cov.push(1 / (1 + Math.exp(-y[192 + s])))
    }
    game.push({ t: t / 1000, p, cov })
    const events = [], next = cov.filter(c => c > HIDDEN).length >= HANDS ? 'moving' : 'stable'
    if (next !== state) events.push({ type: 'state', state: state = next, t })
    if (game.best() !== best) { // it may also change moves of before
      best = game.best()
      found = game.moves().map(m => ({ ...m, t: Math.round(m.t * 1000) }))
      told = false
      events.push({ ...history().at(-1), type: 'move' })
    }
    const squares = best.code.flatMap((c, s) => cov[s] <= HIDDEN && p[s].indexOf(Math.max(...p[s])) !== kind(c) ? [name(s)] : [])
    // Undone because it was not played yet: once the board shows it so, it can be played.
    if (undone.length) {
      if (undone.some(m => [m.from, m.to].some(s => squares.includes(s) || cov[index(s)] > HIDDEN))) without = null
      else if (t - (without ??= t) >= AGAIN) undone.length = 0
    }
    if (squares.length <= WRONG) { since = null; told = false } else since ??= t
    if (since !== null && !told && t - since >= LOST) { told = true; events.push({ type: 'illegal', squares, t }) }
    return events
  }

  return {
    push,
    history,
    corners: () => corners,
    fast: () => false,
    play(san) {
      const { from, to } = chessAt(history()).move(san)
      restart([...history(), { san, from, to, t: last }])
    },
    jump: fen => restart([...history(), { gap: true, fen, t: last }]),
    undo() {
      const moves = history(), out = moves.pop()
      if (out) restart(moves, [...(moves.length === given.length ? undone : []), ...(out.gap ? [] : [out])])
    },
  }
}
