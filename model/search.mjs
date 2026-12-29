// The game that best explains the predictions of a whole video: search by time, pruned.
// frames: [{ t (s), p: [64 x [empty, white, black]], cov: [64] }], squares a8..h8, a7..h1
import { Chess } from 'chess.js'
export const START = new Chess().fen()
const key = fen => fen.split(' ').slice(0, 4).join(' ')
export const place = fen => fen.split(' ')[0]
export function squaresOf(fen) {
  const k = new Uint8Array(64)
  let s = 0
  for (const c of place(fen)) if (c === '/') continue; else if (c > '0' && c < '9') s += +c; else k[s++] = c < 'a' ? 1 : 2
  return k
}
const known = new Map()
function node(fen) { // the moves of a position and the squares each one changes
  const id = key(fen)
  let n = known.get(id)
  if (n) return n
  if (known.size > 200000) known.clear()
  const board = squaresOf(fen)
  n = { board, next: null, fen }
  known.set(id, n)
  return n
}
const nextOf = n => n.next ??= new Chess(n.fen).moves({ verbose: true }).filter(m => !m.promotion || m.promotion === 'q').map(m => {
  const after = squaresOf(m.after), change = []
  for (let s = 0; s < 64; s++) if (after[s] !== n.board[s]) change.push([s, n.board[s], after[s]])
  return { san: m.san, fen: m.after, id: key(m.after), change }
})
// price: what a move costs, in nats. floor: least probability believed. rate: pictures per second that count as whole evidence,
// so 8 pictures/s are not worth twice 4. cap: most that one square can say against its content in one go (it recovers while they agree): a model that
// always reads a square wrong must not be worth more than the rest of the board. beam and far: positions kept, and how much worse than the best they may be.
// steps: most moves between two pictures.
export function search(frames, { price = 8, floor = 0.02, rate = 4, cap = 15, beam = 60, far = 60, hidden = 0.5, steps = 2, from = START } = {}) {
  let live = [{ id: key(from), fen: from, cum: 0, prev: null, san: null, owed: new Float64Array(64) }]
  const table = new Float64Array(192), fps = frames.length > 1 ? (frames.length - 1) / (frames.at(-1).t - frames[0].t) : rate, w = rate / Math.max(rate, fps)
  const cheap = (a, b) => a.cum - b.cum
  for (const { t, p, cov } of frames) {
    for (let s = 0; s < 64; s++) {
      const top = Math.max(...p[s])
      for (let k = 0; k < 3; k++) table[s * 3 + k] = cov?.[s] > hidden ? 0 : w * Math.log(top / Math.max(Math.min(floor, top), p[s][k]))
    }
    const all = new Map()
    for (const x of live) {
      const { board } = node(x.fen), pay = new Float64Array(64), owed = x.owed.slice()
      let cum = x.cum
      for (let s = 0; s < 64; s++) { const c = table[s * 3 + board[s]]; cum += pay[s] = Math.min(cap - owed[s], c); owed[s] = c < 0.1 ? owed[s] * 0.7 : owed[s] + pay[s] }
      all.set(x.id, { ...x, cum, pay, owed })
    }
    let best = Math.min(...[...all.values()].map(x => x.cum)), layer = [...all.values()]
    for (let i = 0; i < steps && layer.length; i++) {
      const kids = new Map()
      for (const x of layer) {
        if (x.cum + price > best + far) continue
        for (const m of nextOf(node(x.fen))) {
          let cum = x.cum + price
          for (const [s, , b] of m.change) cum += Math.min(cap, table[s * 3 + b]) - x.pay[s]
          if (cum > best + far || cum >= (all.get(m.id)?.cum ?? Infinity) || cum >= (kids.get(m.id)?.cum ?? Infinity)) continue
          kids.set(m.id, { id: m.id, fen: m.fen, cum, prev: x, san: m.san, t, change: m.change })
        }
      }
      // the squares that changed start their account again
      layer = [...kids.values()].sort(cheap).slice(0, beam)
      for (const x of layer) {
        x.owed = x.prev.owed.slice(); x.pay = x.prev.pay.slice()
        for (const [s, , b] of x.change) x.owed[s] = x.pay[s] = Math.min(cap, table[s * 3 + b])
        all.set(x.id, x); best = Math.min(best, x.cum)
      }
    }
    live = [...all.values()].sort(cheap).slice(0, beam).filter(x => x.cum <= best + far)
    for (const x of live) x.change = null
  }
  const ends = live, moves = []
  for (let x = ends[0]; x.san; x = x.prev) moves.unshift({ san: x.san, t: x.t })
  return { moves, cost: ends[0].cum, lead: ends[1] ? ends[1].cum - ends[0].cum : Infinity }
}
// right: recorded positions that did happen, in order. invented: the others. missed: moves never recorded. start: right moves from the first one.
export function score(moves, truth, from = START) {
  const c = new Chess(from), g = new Chess(from), fens = [place(from)]
  for (const m of truth) { c.move(m); fens.push(place(c.fen())) }
  // longest list in order, so that one wrong position does not spoil the rest
  const at = moves.map(m => { m.gap ? g.load(m.fen) : g.move(m.san); return place(g.fen()) })
  let L = new Array(fens.length).fill(0)
  for (const f of at) { const M = L.slice(); for (let i = 1; i < fens.length; i++) M[i] = Math.max(M[i - 1], L[i], fens[i] === f ? L[i - 1] + 1 : 0); L = M }
  const right = L.at(-1)
  let start = 0
  while (start < moves.length && start < truth.length && moves[start].san === truth[start]) start++
  return { right, invented: moves.length - right, missed: truth.length - right, start, total: truth.length, exact: start === truth.length && moves.length === start }
}
