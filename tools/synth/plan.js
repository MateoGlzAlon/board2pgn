// PGN -> deterministic script: initial pieces and, for each move, what the hand carries and when.
import { Chess } from 'chess.js'
import { rng } from './rng.js'

// a->h = +x; rank 1 = +z (White), rank 8 = -z
export const squareXZ = sq => [sq.charCodeAt(0) - 97 - 3.5, 3.5 - (sq.charCodeAt(1) - 49)]

export function makePlan(pgn, cfg, maxPlies = Infinity) {
  const game = new Chess()
  game.loadPgn(pgn)
  const moves = game.history({ verbose: true }).slice(0, maxPlies)
  const rand = rng(cfg.seed)
  const between = (a, b) => a + (b - a) * rand()

  const poseOn = (sq, color) => {
    const [x, z] = squareXZ(sq)
    return { x: x + between(-0.11, 0.11), z: z + between(-0.11, 0.11), rot: (color === 'w' ? 0 : Math.PI) + between(-0.45, 0.45) }
  }
  const aside = { w: 0, b: 0 }
  const poseAside = owner => {
    const n = aside[owner]++
    return {
      x: cfg.captureSide * (5.7 + Math.floor(n / 4) * 0.95 + between(-0.08, 0.08)),
      z: (owner === 'w' ? 1 : -1) * (3.6 - (n % 4) * 0.95) + between(-0.1, 0.1),
      rot: between(0, 6.28),
    }
  }

  const pieces = []
  const at = {} // square -> piece
  const add = (type, color, pose) => {
    const p = { id: pieces.length, type, color, ...pose }
    pieces.push(p)
    return p
  }
  for (const cell of new Chess().board().flat().filter(Boolean)) at[cell.square] = add(cell.type, cell.color, poseOn(cell.square, cell.color))
  const pose = pieces.map(({ x, z, rot }) => ({ x, z, rot }))
  // Promotion queens wait beside the board from the start, as in a real game.
  const spare = moves.filter(m => m.promotion).map(m => {
    const p = add(m.promotion, m.color, poseAside(m.color))
    pose[p.id] = { x: p.x, z: p.z, rot: p.rot }
    return p
  })

  // The difficulties use their own random stream, so videos without them do not change.
  const hard = cfg.hard
  const hrand = rng(cfg.seed + 5000)
  const chance = p => hrand() < p
  const hbetween = (a, b) => a + (b - a) * hrand()
  const feints = []
  let bumpAt = null

  // Brushes a piece next to the square: it shifts a little, without leaving its square or touching another piece.
  const RADIUS = { p: .29, r: .33, n: .33, b: .32, q: .37, k: .38 }
  const nudgeNear = (sq, used, t0) => {
    const [cx, cz] = squareXZ(sq)
    const near = Object.entries(at).filter(([s, p]) => {
      const [x, z] = squareXZ(s)
      return s !== sq && !used.has(p.id) && Math.max(Math.abs(x - cx), Math.abs(z - cz)) === 1
    })
    if (!near.length) return []
    const [s, p] = near[Math.floor(hrand() * near.length)]
    const [x, z] = squareXZ(s), from = pose[p.id]
    const a = Math.atan2(from.z - cz, from.x - cx) + hbetween(-.7, .7), d = hbetween(.07, .17)
    const keep = (v, c) => Math.min(c + .22, Math.max(c - .22, v))
    const to = { x: keep(from.x + Math.cos(a) * d, x), z: keep(from.z + Math.sin(a) * d, z), rot: from.rot + hbetween(-.5, .5) }
    const clash = Object.values(at).some(o => o !== p && Math.hypot(pose[o.id].x - to.x, pose[o.id].z - to.z) < (RADIUS[o.type] + RADIUS[p.type]) * (cfg.pieces.scale ?? 1))
    if (clash) return []
    pose[p.id] = to
    return [{ id: p.id, from, to, t0, t1: t0 + hbetween(.12, .25) }]
  }

  let t = 2
  const steps = moves.map((m, i) => {
    if (hard && chance(hard.feint)) {
      // Feint: the hand comes in, hesitates over one or two squares and leaves without touching anything.
      const over = sq => { const [x, z] = squareXZ(sq); return { x, z } }
      const other = m.from[0] + (m.color === 'w' ? '3' : '6')
      const f = { feint: true, color: m.color, start: t, enterEnd: t + hbetween(.5, .8), over: [over(m.from), over(other)], carries: [], nudges: [] }
      f.exitStart = f.enterEnd + hbetween(1, 2.2)
      f.end = f.exitStart + hbetween(.5, .75)
      feints.push(f)
      t = f.end + hbetween(.9, 1.6)
    }
    const start = t
    const carries = []
    const carry = (piece, to, high) => {
      const from = pose[piece.id]
      const dist = Math.hypot(to.x - from.x, to.z - from.z)
      const t0 = t + between(0.08, 0.22) // closes the fingers
      const t1 = t0 + 0.42 + dist * 0.045 + between(0, 0.2)
      carries.push({ id: piece.id, from, to, t0, t1, lift: high ? 1.9 : 0.3 + between(0, 0.25) })
      pose[piece.id] = to
      t = t1 + between(0.08, 0.2)
    }
    const next = () => { t += between(0.25, 0.38) } // the hand goes to another piece

    t += between(0.5, 0.75)
    const enterEnd = t
    const hover = !!hard && chance(hard.hover)
    if (hover) t += hbetween(1, 2) + .3 // last .3 s to come down to the piece
    if (m.captured) {
      const sq = m.isEnPassant() ? m.to[0] + m.from[1] : m.to
      carry(at[sq], poseAside(m.color), true)
      delete at[sq]
      next()
    }
    const mover = at[m.from]
    delete at[m.from]
    if (m.promotion) {
      carry(mover, poseAside(m.color), true)
      next()
      at[m.to] = spare.shift()
      carry(at[m.to], poseOn(m.to, m.color), true)
    } else {
      at[m.to] = mover
      carry(mover, poseOn(m.to, m.color), m.piece === 'n')
    }
    if (m.isKingsideCastle() || m.isQueensideCastle()) {
      const [rf, rt] = m.isKingsideCastle() ? ['h', 'f'] : ['a', 'd']
      const r = m.from[1]
      at[rt + r] = at[rf + r]
      delete at[rf + r]
      next()
      carry(at[rt + r], poseOn(rt + r, m.color), true)
    }
    let nudges = []
    if (hard && chance(hard.nudge)) nudges = nudgeNear(m.to, new Set(carries.map(c => c.id)), carries.at(-1).t1 - .1)
    if (hard && chance(hard.linger)) t += hbetween(1, 2)
    const exitStart = t
    t += between(0.5, 0.75)
    const step = { san: m.san, color: m.color, start, enterEnd, carries, exitStart, end: t, ...(hard && { hover, nudges }) }

    const real = new Chess(m.after)
    for (const f of 'abcdefgh') for (const r of '12345678') {
      const a = at[f + r], b = real.get(f + r)
      if (a?.type !== b?.type || a?.color !== b?.color) throw new Error(`${m.san}: the scene does not match on ${f + r}`)
    }
    t += between(0.8, 1.7)
    if (hard?.bump && i === Math.floor(moves.length * .4)) { bumpAt = t; t += 1.5 }
    return step
  })
  const plan = { pieces, steps, duration: t + 1 }
  if (!hard) return plan

  const every = (a, b, make) => {
    const list = []
    for (let s = hbetween(4, a); s < t; s += hbetween(a, b)) list.push(make(s))
    return list
  }
  return {
    ...plan, feints, bumpAt,
    gains: every(7, 16, s => ({ t: s, gain: 1 + hbetween(-1, 1) * hard.autoExposure })),
    passes: hard.person ? every(12, 24, s => ({ t: s, dur: hbetween(4, 8), dir: chance(.5) ? 1 : -1, stop: hbetween(-4, 4), height: hbetween(0, 5) })) : [],
  }
}
