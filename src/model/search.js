// The most believable game that explains what the squares looked like in each picture: many games are followed at once.
import { Chess } from 'chess.js'
import { movesOf, name, rootGame } from './rules.js'

const PRICE = 8 // of each move: it must explain at least this much
const FLOOR = 0.02 // no square is ever less believable than this
const RATE = 4 // pictures per second with full weight; more pictures than that share it
const CAP = 15 // the most that one square can cost while it stays wrong
const BEAM = 60 // games followed at once
const FAR = 60 // a game this much worse than the best is dropped
const HIDDEN = 0.5 // a square covered more than this says nothing
const STEPS = 2 // moves that may appear between two pictures

export const kind = c => c ? c[0] === 'w' ? 1 : 2 : 0
const keyOf = g => g.key ??= g.code.join() + g.turn + g.rights + g.ep
const cheap = (a, b) => a.cum - b.cum

// fen: the position at the start. banned: first moves that did not happen, such as { from: 'e2', to: 'e4' }
export function search(fen = new Chess().fen(), banned = []) {
  const table = new Float64Array(192)
  const start = rootGame(fen, new Chess(fen).board().flat().map(p => p ? p.color + p.type : ''))
  let live = [{ g: start, cum: 0, prev: null, t: 0, owed: new Float64Array(64) }], first = null, n = 0

  // p: for each square, how believable are empty, white and black; cov: how believable it is that something covers it
  function push({ t, p, cov }) {
    first ??= t; n++
    const w = n < 3 ? 1 : Math.min(1, RATE * (t - first) / (n - 1))
    for (let s = 0; s < 64; s++) {
      const top = Math.max(...p[s]), low = Math.min(FLOOR, top)
      for (let k = 0; k < 3; k++) table[s * 3 + k] = cov[s] > HIDDEN ? 0 : w * Math.log(top / Math.max(low, p[s][k]))
    }
    const all = new Map()
    let best = Infinity
    for (const x of live) {
      const { code } = x.g, pay = new Float64Array(64), owed = x.owed
      for (let s = 0; s < 64; s++) {
        const c = table[s * 3 + kind(code[s])]
        x.cum += pay[s] = Math.min(CAP - owed[s], c)
        owed[s] = c < 0.1 ? owed[s] * 0.7 : owed[s] + pay[s]
      }
      x.pay = pay; best = Math.min(best, x.cum); all.set(keyOf(x.g), x)
    }
    let layer = live
    for (let i = 0; i < STEPS && layer.length; i++) {
      const kids = new Map()
      for (const x of layer) {
        const base = x.cum + PRICE
        if (base > best + FAR) continue
        const cost = (squares, codes) => squares.reduce((sum, s, j) => sum + Math.min(CAP, table[s * 3 + kind(codes[j])]) - x.pay[s], base)
        for (const g of movesOf(x.g, (squares, codes) => cost(squares, codes) <= best + FAR)) {
          if (x.g === start && banned.some(b => b.from === name(g.from) && b.to === name(g.to))) continue
          const key = keyOf(g), cum = cost(g.squares, g.codes)
          if (cum < (all.get(key)?.cum ?? Infinity) && cum < (kids.get(key)?.cum ?? Infinity)) kids.set(key, { g, cum, prev: x, t })
        }
      }
      layer = [...kids.values()].sort(cheap).slice(0, BEAM)
      for (const x of layer) {
        x.owed = x.prev.owed.slice(); x.pay = x.prev.pay.slice()
        x.g.squares.forEach((s, j) => { x.owed[s] = x.pay[s] = Math.min(CAP, table[s * 3 + kind(x.g.codes[j])]) })
        all.set(keyOf(x.g), x); best = Math.min(best, x.cum)
      }
    }
    live = [...all.values()].sort(cheap).slice(0, BEAM).filter(x => x.cum <= best + FAR)
  }

  function path() {
    const all = []
    for (let x = live[0]; x.prev; x = x.prev) all.unshift(x)
    return all
  }

  // The moves of the best game so far, with the second when each was seen
  function moves() {
    const chess = new Chess(fen)
    return path().map(({ g, t }) => {
      const { san, from, to } = chess.move({ from: name(g.from), to: name(g.to), promotion: 'q' })
      return { san, from, to, t }
    })
  }
  // The same moves without their notation, which takes longer
  const steps = () => path().map(({ g, t }) => ({ move: name(g.from) + name(g.to), t }))
  return { push, moves, steps, best: () => live[0].g }
}
