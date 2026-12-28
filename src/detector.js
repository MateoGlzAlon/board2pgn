import { Chess } from 'chess.js'
import { camera, homography, silhouette } from './geometry.js'
import { identify } from './identify.js'
import { index, movesOf, name, PIECES, rootGame } from './rules.js'

// General settings (times in ms, areas in squares)
const SETTLE = 300 // a pixel counts as still after this time without changing
const DWELL_MOVE = 350
const DWELL_WEAK = 1100 // the same, when the evidence is thin
const DWELL_SEEN = 600
const DWELL_DOUBT = 2500 // after a settled board that contradicted the move
const DWELL_WARN = 1500
const MAX_MOTION = 0.25 // moving area, in squares, still considered calm
const DWELL_BUSY = 500 // when something still moves elsewhere on the board
const MIN_SUM = 0.35 // smallest total gain over "nothing happened"
const MIN_WORST = -0.08 // no changed square may get worse than this
const MIN_MARGIN = 0.04 // smallest lead over the second best move

const RELIEF = 0.01 // how much new relief gives a piece away

const EMPTY = 0, EDGE = 1, WHITE = 2, BLACK = 3

const NO_CALM = 15000, WATCH = 60000 // ms

// Two readers watch from the start: a strict one, that waits for a calm board, and one that follows the game
// with hands over it. The first decides unless calm is too rare; then the second, that has read it all, takes over.
export function createDetector(options) {
  const strict = reader(options)
  let main = strict, quick = reader({ ...options, fast: true }), firstT = null
  const names = d => d.history().map(m => m.san ?? m.fen).join()
  // shortcut: a game that starts calm stays with the strict reader, watch it all the time if hurried endings matter
  const push = (rgba, t) => {
    firstT ??= t
    if (!quick || main === quick) return main.push(rgba, t)
    const events = strict.push(rgba, t), other = quick.push(rgba, t)
    if (events.some(e => e.type === 'gap')) quick = null // the strict one found its way back
    else if (t - strict.calmAt() > NO_CALM && quick.history().length >= strict.history().length) {
      main = quick
      quick.lead()
      const news = names(quick) === names(strict) ? [] : quick.history().slice(-1)
      return [...other.filter(e => e.type !== 'move' && e.type !== 'gap'), ...news.map(m => ({ type: m.gap ? 'gap' : 'move', fen: quick.fen(), ...m }))]
    }
    if (t - firstT > WATCH) quick = null
    return events
  }
  // A correction holds for both, if they agree so far
  const both = change => (...args) => {
    if (quick && main !== quick && names(quick) !== names(strict)) quick = null
    const result = change(main, ...args)
    if (quick && main !== quick) change(quick, ...args)
    return result
  }
  return {
    push, play: both((d, san) => d.play(san)), jump: both((d, fen) => d.jump(fen)), undo: both(d => d.undo()),
    fast: () => main === quick, // the reader for fast games has taken over
    fen: () => main.fen(), pgn: () => main.pgn(), history: () => main.history(),
  }
}

function reader({ width, height, corners, debug, fast = false }) {
  let chess = new Chess()
  const { project, eye } = camera(corners, width, height)

  // --- Samples: grid over the board area, averaging step x step pixels ---
  const quad = corners.map((c, i) => Math.hypot(c[0] - corners[(i + 1) % 4][0], c[1] - corners[(i + 1) % 4][1]))
  const step = Math.max(1, Math.round((quad[0] + quad[1] + quad[2] + quad[3]) / 4 / 170))
  const all = []
  for (let s = 0; s < 64; s++) all.push(...silhouette(project, 'k', s, 1.3))
  const lim = (i, max) => [Math.max(0, Math.floor(Math.min(...all.map(p => p[i])))), Math.min(max, Math.ceil(Math.max(...all.map(p => p[i]))))]
  const [x0, x1] = lim(0, width), [y0, y1] = lim(1, height)
  const gw = Math.floor((x1 - x0) / step), gh = Math.floor((y1 - y0) / step), n = gw * gh
  if (!(gw > 40 && gh > 40)) throw new Error('The board is too small in the picture')

  const squareOf = new Int8Array(n).fill(-1), inner = new Uint8Array(n), grid = new Float32Array(n * 2)
  {
    const [a, b, c, d, e, f, g, h] = homography(corners)
    const i11 = e - f * h, i12 = c * h - b, i13 = b * f - c * e
    const i21 = f * g - d, i22 = a - c * g, i23 = c * d - a * f
    const i31 = d * h - e * g, i32 = b * g - a * h, i33 = a * e - b * d
    for (let p = 0; p < n; p++) {
      const u = x0 + (p % gw + 0.5) * step, v = y0 + ((p / gw | 0) + 0.5) * step
      const w = i31 * u + i32 * v + i33
      const x = (i11 * u + i12 * v + i13) / w, y = (i21 * u + i22 * v + i23) / w
      grid[p * 2] = x; grid[p * 2 + 1] = y
      if (x < 0 || y < 0 || x >= 8 || y >= 8) continue
      squareOf[p] = (y | 0) * 8 + (x | 0)
      const fx = x % 1, fy = y % 1
      inner[p] = fx > 0.08 && fx < 0.92 && fy > 0.08 && fy < 0.92 ? 1 : 0
    }
  }
  let onBoard = 0
  for (let p = 0; p < n; p++) if (squareOf[p] >= 0) onBoard++
  const area = onBoard / 64

  // Samples that can matter: the board plus anything a piece can cover
  const reach = Uint8Array.from(squareOf, s => s >= 0 ? 1 : 0)
  for (let s = 0; s < 64; s++) for (const p of raster(silhouette(project, 'k', s, 1.3))) reach[p] = 1

  function raster(poly) {
    const out = []
    const ys = poly.map(q => q[1])
    const r0 = Math.max(0, Math.floor((Math.min(...ys) - y0) / step)), r1 = Math.min(gh - 1, Math.ceil((Math.max(...ys) - y0) / step))
    for (let r = r0; r <= r1; r++) {
      const v = y0 + (r + 0.5) * step
      let lo = Infinity, hi = -Infinity
      poly.forEach((a, i) => {
        const b = poly[(i + 1) % poly.length]
        if ((a[1] <= v) === (b[1] <= v)) return
        const x = a[0] + (b[0] - a[0]) * (v - a[1]) / (b[1] - a[1])
        lo = Math.min(lo, x); hi = Math.max(hi, x)
      })
      for (let c = Math.max(0, Math.ceil((lo - x0) / step - 0.5)); c < gw && x0 + (c + 0.5) * step < hi; c++) out.push(r * gw + c)
    }
    return Int32Array.from(out)
  }
  const shapes = {}
  const shape = (type, s) => shapes[type + s] ??= { core: raster(silhouette(project, type, s, 0.72)), outer: raster(silhouette(project, type, s, 1.25)) }
  // Far to near: what is near covers the rest
  const order = Array.from({ length: 64 }, (_, s) => s).sort((a, b) => dist(b) - dist(a))
  function dist(s) { return Math.hypot(s % 8 + 0.5 - eye[0], (s >> 3) + 0.5 - eye[1]) }

  // What each sample should show with these pieces: empty, edge or piece (and from which square)
  const boardOf = c => c.board().flat()
  function render(pieces, kind, owner) {
    kind.fill(EMPTY); owner.fill(-1)
    for (const s of order) {
      const pc = pieces[s]
      if (!pc) continue
      const { core, outer } = shape(pc.type, s), k = pc.color === 'w' ? WHITE : BLACK
      for (const p of outer) { kind[p] = EDGE; owner[p] = s }
      for (const p of core) { kind[p] = k; owner[p] = s }
    }
  }

  // --- Imagen: log RGB por muestra ---
  const LOG = Float32Array.from({ length: 256 * 4 + 1 }, (_, i) => Math.log(i / 4 + 24))
  const raw = new Float32Array(n * 3), cur = new Float32Array(n * 3), ref = new Float32Array(n * 3), empty = new Float32Array(n * 3)
  const anchor = new Float32Array(n * 3), changed = new Float64Array(n).fill(-Infinity)
  const kind0 = new Uint8Array(n), owner0 = new Int8Array(n), kind1 = new Uint8Array(n), owner1 = new Int8Array(n)
  const cSame = new Float32Array(n), cEmpty = new Float32Array(n), cWhite = new Float32Array(n), cBlack = new Float32Array(n), cShade = new Float32Array(n)
  const visible = new Uint8Array(n)
  const unseen = new Uint8Array(n) // outside the board and behind a piece since the start: nobody knows what is there
  const blurry = new Uint8Array(n) // reference taken while something (a hand) covered what should be there
  let model = null

  // How far the board has drifted since the first frame, in pixels: [x, per column, per row, y, per column, per row]
  const drift = [0, 0, 0, 0, 0, 0]
  const across = p => (p % gw) / gw - 0.5, down = p => (p / gw | 0) / gh - 0.5
  function sample(rgba) {
    const k = 4 / (step * step), still = drift.every(v => !v)
    for (let r = 0, p = 0; r < gh; r++) for (let c = 0; c < gw; c++, p++) {
      let R = 0, G = 0, B = 0
      if (still) for (let j = 0; j < step; j++) {
        let o = ((y0 + r * step + j) * width + x0 + c * step) * 4
        for (let i = 0; i < step; i++, o += 4) { R += rgba[o]; G += rgba[o + 1]; B += rgba[o + 2] }
      } else {
        const u = c / gw - 0.5, v = r / gh - 0.5
        const x = Math.max(0, Math.min(width - step - 1, x0 + c * step + drift[0] + drift[1] * u + drift[2] * v))
        const y = Math.max(0, Math.min(height - step - 1, y0 + r * step + drift[3] + drift[4] * u + drift[5] * v))
        const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi
        for (let j = 0; j <= step; j++) for (let i = 0; i <= step; i++) {
          const w = (i ? i < step ? 1 : fx : 1 - fx) * (j ? j < step ? 1 : fy : 1 - fy), o = ((yi + j) * width + xi + i) * 4
          R += w * rgba[o]; G += w * rgba[o + 1]; B += w * rgba[o + 2]
        }
      }
      raw[p * 3] = LOG[R * k | 0]; raw[p * 3 + 1] = LOG[G * k | 0]; raw[p * 3 + 2] = LOG[B * k | 0]
    }
  }

  // The camera or the board shifts little by little: follow the grid lines of the first frame.
  // Hands and moved pieces differ a lot from it, so they hardly count.
  let lines = null, first = null, errors = null, sorted = null
  function follow(rgba) {
    sample(rgba)
    if (!first) {
      first = Float32Array.from({ length: n }, (_, p) => bright(raw, p))
      lines = []
      for (let p = gw + 1; p < n - gw - 1; p++) {
        if (squareOf[p] < 0) continue
        const gx = (first[p + 1] - first[p - 1]) / 2 / step, gy = (first[p + gw] - first[p - gw]) / 2 / step
        if (Math.abs(gx) + Math.abs(gy) > 0.05 / step) lines.push(p, gx, gx * across(p), gx * down(p), gy, gy * across(p), gy * down(p))
      }
      lines = Float64Array.from(lines)
      errors = new Float64Array(lines.length / 7); sorted = new Float64Array(lines.length / 7)
      return
    }
    for (let it = 0; it < 4; it++) {
      for (let i = 0; i < errors.length; i++) { const p = lines[i * 7]; errors[i] = bright(raw, p) - first[p] }
      sorted.set(errors)
      const middle = middleOf(sorted) ?? 0
      const flat = new Float64Array(42)
      let good = 0
      for (let i = 0; i < errors.length; i++) {
        const e = errors[i] - middle, l = i * 7 + 1
        if (Math.abs(e) > 0.8) continue
        const w = 1 / (1 + (e / 0.15) ** 2)
        good += w
        for (let a = 0; a < 6; a++) { const wa = w * lines[l + a]; for (let b = a; b < 6; b++) flat[a * 7 + b] += wa * lines[l + b]; flat[a * 7 + 6] -= wa * e }
      }
      if (good < errors.length * 0.2) return // mostly covered
      const M = Array.from({ length: 6 }, (_, a) => flat.slice(a * 7, a * 7 + 7))
      const add = solve(M)
      const size = Math.max(Math.hypot(add[0], add[3]), Math.hypot(add[1], add[4]) / 2, Math.hypot(add[2], add[5]) / 2)
      if (size < 0.2 || size > 6) return
      for (let i = 0; i < 6; i++) drift[i] += add[i]
      sample(rgba)
    }
  }
  // The value sort() would leave in the middle, without sorting everything. It reorders v
  function middleOf(v) {
    const k = v.length >> 1
    for (let lo = 0, hi = v.length - 1; lo < hi;) {
      const x = v[lo + hi >> 1]
      let i = lo, j = hi
      while (i <= j) {
        while (v[i] < x) i++
        while (v[j] > x) j--
        if (i <= j) { const e = v[i]; v[i++] = v[j]; v[j--] = e }
      }
      if (k <= j) hi = j
      else if (k >= i) lo = i
      else break
    }
    return v[k]
  }
  function solve(M) {
    for (let a = 0; a < 6; a++) { for (let b = 0; b < a; b++) M[a][b] = M[b][a]; }
    for (let a = 0; a < 6; a++) {
      M[a][a] += 0.5
      for (let q = 0; q < 6; q++) if (q !== a) { const f = M[q][a] / M[a][a]; for (let c = a; c < 7; c++) M[q][c] -= f * M[a][c] }
    }
    return M.map((r, i) => r[6] / r[i])
  }

  const sum3 = (a, q) => a[q * 3] + a[q * 3 + 1] + a[q * 3 + 2]
  // Cost 0..1 between two images. A shadow lowers the brightness smoothly and costs little;
  // a piece with the same tone as its square is given away by its relief.
  let shift = 0 // brightness change of the last diff()
  // The exponentials of each picture, kept from one call to the next while measure() runs
  const table = src => ({ src, sum: new Float64Array(n), exp: new Float64Array(n * 3), noise: new Float64Array(n), made: new Int32Array(n) })
  const tables = { cur: table(cur), ref: table(ref), empty: table(empty) }
  let pass = 0
  function prepare() {
    pass++
    for (const { src, sum } of Object.values(tables)) for (let p = 0, o = 0; p < n; p++, o += 3) sum[p] = src[o] + src[o + 1] + src[o + 2]
  }
  // Same as diff(cur, b.src, p, gain, q), only while measure() runs. It stops with Infinity once the result is sure to pass `enough`
  function quickDiff(b, p, q, enough) {
    const a = tables.cur, A = a.sum, B = b.sum, x = p % gw, l = x ? 1 : 0, r = x < gw - 1 ? 1 : 0, u = p >= gw ? gw : 0, w = p < n - gw ? gw : 0
    const h = A[p + r] - A[p - l] - B[q + r] + B[q - l], v = A[p + w] - A[p - u] - B[q + w] + B[q - u]
    const relief = (h * h + v * v) / 9
    const o = p * 3, k = q * 3
    const d0 = cur[o] - gain[0] - b.src[k], d1 = cur[o + 1] - gain[1] - b.src[k + 1], d2 = cur[o + 2] - gain[2] - b.src[k + 2]
    shift = (d0 + d1 + d2) / 3
    if (relief < 0.004 && Math.max(Math.abs(d0), Math.abs(d1), Math.abs(d2)) < 0.03) return 0
    if (relief / RELIEF > enough) return Infinity
    const E = a.exp, F = b.exp
    if (a.made[p] !== pass) {
      a.made[p] = pass
      for (let i = 0; i < 3; i++) E[o + i] = Math.exp(cur[o + i] - gain[i]) - 24
      const low = Math.min(E[o], E[o + 1], E[o + 2]) + 24
      a.noise[p] = 0.012 + 36 / (low * low)
    }
    if (b.made[q] !== pass) {
      b.made[q] = pass
      for (let i = 0; i < 3; i++) F[k + i] = Math.exp(b.src[k + i]) - 24
      b.noise[q] = F[k] * F[k] + F[k + 1] * F[k + 1] + F[k + 2] * F[k + 2] + 1
    }
    const f = Math.max(0, (E[o] * F[k] + E[o + 1] * F[k + 1] + E[o + 2] * F[k + 2]) / b.noise[q])
    const c0 = Math.log((E[o] + 24) / (f * F[k] + 24)), c1 = Math.log((E[o + 1] + 24) / (f * F[k + 1] + 24)), c2 = Math.log((E[o + 2] + 24) / (f * F[k + 2] + 24))
    return (c0 * c0 + c1 * c1 + c2 * c2) / a.noise[p] + relief / RELIEF
  }
  function diff(a, b, p, g, q = p) {
    const x = p % gw, l = x ? 1 : 0, r = x < gw - 1 ? 1 : 0, u = p >= gw ? gw : 0, w = p < n - gw ? gw : 0
    const relief = ((sum3(a, p + r) - sum3(a, p - l) - sum3(b, q + r) + sum3(b, q - l)) ** 2 + (sum3(a, p + w) - sum3(a, p - u) - sum3(b, q + w) + sum3(b, q - u)) ** 2) / 9
    const o = p * 3, k = q * 3
    const d0 = a[o] - g[0] - b[k], d1 = a[o + 1] - g[1] - b[k + 1], d2 = a[o + 2] - g[2] - b[k + 2]
    const m = shift = (d0 + d1 + d2) / 3
    // Practically identical: skip the expensive part
    if (Math.max(Math.abs(d0), Math.abs(d1), Math.abs(d2)) < 0.03 && relief < 0.004) return 0
    // Colour: what remains after darkening or lightening b by a factor
    const a0 = Math.exp(a[o] - g[0]) - 24, a1 = Math.exp(a[o + 1] - g[1]) - 24, a2 = Math.exp(a[o + 2] - g[2]) - 24
    const b0 = Math.exp(b[k]) - 24, b1 = Math.exp(b[k + 1]) - 24, b2 = Math.exp(b[k + 2]) - 24
    const f = Math.max(0, (a0 * b0 + a1 * b1 + a2 * b2) / (b0 * b0 + b1 * b1 + b2 * b2 + 1))
    const c = Math.log((a0 + 24) / (f * b0 + 24)) ** 2 + Math.log((a1 + 24) / (f * b1 + 24)) ** 2 + Math.log((a2 + 24) / (f * b2 + 24)) ** 2
    // In dark areas the video codec shifts the colour by several levels
    const noise = 0.012 + 36 / (Math.min(a0, a1, a2) + 24) ** 2
    return c / noise + relief / RELIEF
  }
  const toCost = (d, m, dark) => 1 - Math.exp(-Math.max(0, d + (m < 0 ? m * m / dark : m * m / 0.15) - 1) / 2)

  const gain = [0, 0, 0]
  function measureGain() {
    for (let ch = 0; ch < 3; ch++) {
      const v = []
      for (let p = 0; p < n; p += 29) if (squareOf[p] >= 0 && visible[p]) v.push(cur[p * 3 + ch] - ref[p * 3 + ch])
      gain[ch] = v.length ? median(v) : 0
    }
  }

  // Learns the colour of the empty squares and of each side from what is in view. Medians, because a hand may cover a part.
  const seenEmpty = new Uint8Array(n), weight = new Float32Array(n).fill(1)
  const median = v => Float64Array.from(v).sort()[v.length >> 1]
  function learnLooks(src, ok) {
    const zero = [0, 0, 0]
    for (const parity of [0, 1]) {
      const bySquare = new Map()
      for (let p = 0; p < n; p += 3) {
        const s = squareOf[p]
        if (s < 0 || (s % 8 + (s >> 3)) % 2 !== parity || !inner[p] || kind0[p] !== EMPTY || !ok(p)) continue
        if (!bySquare.has(s)) bySquare.set(s, [])
        bySquare.get(s).push(p)
      }
      const spots = [...bySquare].filter(([, v]) => v.length * 3 > area * 0.2)
      if (spots.length < 5) continue
      const fit = [0, 1, 2].map(ch => plane(spots.map(([s, v]) => [s % 8 + 0.5, (s >> 3) + 0.5, median(v.map(p => src[p * 3 + ch]))])))
      for (let p = 0; p < n; p++) {
        const s = squareOf[p]
        if (s < 0 || seenEmpty[p] || (s % 8 + (s >> 3)) % 2 !== parity) continue
        for (let ch = 0; ch < 3; ch++) empty[p * 3 + ch] = fit[ch][0] + fit[ch][1] * grid[p * 2] + fit[ch][2] * grid[p * 2 + 1]
      }
    }
    // The strict reader takes the whole range of looks: a piece in shadow is still that piece
    const looks = [WHITE, BLACK].map((k, j) => {
      if (!fast) {
        const m = [0, 0, 0], v = [0, 0, 0], f = [0, 0, 0]
        let c = 0
        for (let p = 0; p < n; p++) if (kind0[p] === k && ok(p)) { feat(src, p, m, zero); c++ }
        for (let i = 0; i < 3; i++) m[i] /= c || 1
        for (let p = 0; p < n; p++) if (kind0[p] === k && ok(p)) { f[0] = f[1] = f[2] = 0; feat(src, p, f, zero); for (let i = 0; i < 3; i++) v[i] += (f[i] - m[i]) ** 2 }
        return { m, v: v.map((x, i) => x / (c || 1) + (i ? 0.004 : 0.03)) }
      }
      const v = [[], [], []], f = [0, 0, 0]
      for (let p = 0; p < n; p += 2) if (kind0[p] === k && ok(p)) { f[0] = f[1] = f[2] = 0; feat(src, p, f, zero); for (let i = 0; i < 3; i++) v[i].push(f[i]) }
      if (v[0].length < area * 0.5 && model) return model[j]
      const m = v.map(median)
      return { m, v: v.map((x, i) => Math.min(0.2, (1.5 * median(x.map(y => Math.abs(y - m[i])))) ** 2) + (i ? 0.004 : 0.03)) }
    })
    model = looks
    // Where a side looks like the empty square, only the outline gives a piece away: make it count more
    const f = [0, 0, 0]
    for (let p = 0; p < n; p++) {
      weight[p] = 1
      if (squareOf[p] < 0 || !seenEmpty[p]) continue
      f[0] = f[1] = f[2] = 0; feat(empty, p, f, zero)
      weight[p] += 4 * (1 - Math.min(unlike(0, f), unlike(1, f)))
    }
  }
  // 0..1: how little a look [brightness, colour, colour] resembles the pieces of a side
  function unlike(side, f, looks = model) {
    const { m, v } = looks[side]
    return 1 - Math.exp(-((f[0] - m[0]) ** 2 / v[0] + (f[1] - m[1]) ** 2 / v[1] + (f[2] - m[2]) ** 2 / v[2]) / 6)
  }
  function calibrate() {
    render(boardOf(chess), kind0, owner0)
    ref.set(cur)
    for (let p = 0; p < n; p++) if (squareOf[p] < 0) for (let ch = 0; ch < 3; ch++) empty[p * 3 + ch] = ref[p * 3 + ch]
    for (let p = 0; p < n; p++) unseen[p] = squareOf[p] < 0 && kind0[p] !== EMPTY ? 1 : 0
    seenEmpty.fill(0)
    learnLooks(ref, () => true)
    learnEmpty()
    // A hand may be there in the first picture: do not take it for the look of the pieces
    const f = [0, 0, 0], start = boardOf(chess)
    for (let p = 0; p < n; p++) {
      const k = kind0[p]
      blurry[p] = 0
      if (k === EMPTY) continue
      f[0] = f[1] = f[2] = 0; feat(ref, p, f, f.slice())
      const own = unlike(k === EDGE ? (start[owner0[p]].color === 'w' ? 0 : 1) : k === WHITE ? 0 : 1, f)
      blurry[p] = (k === EDGE && squareOf[p] >= 0 ? Math.min(own, toCost(diff(ref, empty, p, [0, 0, 0]), shift, 0.6)) : k === EDGE ? 0 : own) > 0.5 ? 1 : 0
    }
    debug?.({ model, eye, step, gw, gh, area })
  }
  // brightness and two colour axes
  function feat(src, p, out, g) {
    const o = p * 3, r = src[o] - g[0], q = src[o + 1] - g[1], b = src[o + 2] - g[2]
    out[0] += (r + q + b) / 3; out[1] += r - q; out[2] += q - b
  }
  // Smooth light over the board, from the colour of each empty square: [x, y, value]
  function plane(spots) {
    let w = [median(spots.map(q => q[2])), 0, 0]
    for (let it = 0, tol = 0.4; it < 4; it++, tol = Math.max(0.15, tol * 0.6)) {
      const M = [[1e-6, 0, 0, 0], [0, 200, 0, 0], [0, 0, 200, 0]]
      for (const [u, v, y] of spots) {
        const x = [1, u - 4, v - 4]
        if (Math.abs(y - w[0] - w[1] * x[1] - w[2] * x[2]) > tol) continue
        for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) M[i][j] += x[i] * x[j]; M[i][3] += x[i] * y }
      }
      for (let i = 0; i < 3; i++) for (let r = 0; r < 3; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let c = 0; c < 4; c++) M[r][c] -= f * M[i][c] }
      w = M.map((r, i) => r[3] / r[i])
    }
    return [w[0] - 4 * w[1] - 4 * w[2], w[1], w[2]]
  }
  // Where the position says "empty", keep the real look unless it is in shadow
  function learnEmpty() {
    plans.clear() // they depend on kind0, owner0 and unseen
    for (let p = 0; p < n; p++) {
      if (kind0[p] !== EMPTY) continue
      const o = p * 3
      if (unseen[p] || ref[o] + ref[o + 1] + ref[o + 2] > empty[o] + empty[o + 1] + empty[o + 2] - 0.6) { unseen[p] = 0; seenEmpty[p] = 1; for (let i = 0; i < 3; i++) empty[o + i] = ref[o + i] }
    }
  }

  const bright = (a, p) => (a[p * 3] + a[p * 3 + 1] + a[p * 3 + 2]) / 3

  // Lines and outlines may be one sample off: take the best match around, once the exact one fails
  const around4 = [1, -1, gw, -gw]
  function costOf(b, p, dark) {
    let c = toCost(quickDiff(b, p, p, Infinity), shift, dark)
    if (c > 0.3 && p >= 2 * gw && p < n - 2 * gw) for (let i = 0; i < 4; i++) {
      // A larger difference than this cannot cost less than c
      const d = quickDiff(b, p, p + around4[i], 1.000001 - 2 * Math.log(1 - c))
      if (d === Infinity) continue
      c = Math.min(c, toCost(d, shift, dark))
      if (c < 0.1) break
    }
    return c
  }
  function measure(t) {
    for (let p = 0; p < n; p++) visible[p] = t - changed[p] >= SETTLE ? 1 : 0
    measureGain()
    prepare()
    const { ref, empty } = tables
    const f = [0, 0, 0]
    for (let p = 0; p < n; p++) {
      if (!visible[p] || !reach[p]) { cSame[p] = cEmpty[p] = cWhite[p] = cBlack[p] = cShade[p] = 0; continue }
      const d = quickDiff(ref, p, p, Infinity)
      cSame[p] = toCost(d, shift, 0.6)
      const e = quickDiff(empty, p, p, Infinity)
      cEmpty[p] = toCost(e, shift, 0.6)
      cShade[p] = toCost(e, shift, 6) // empty but in deep shadow
      f[0] = f[1] = f[2] = 0
      feat(cur, p, f, gain)
      cWhite[p] = unlike(0, f); cBlack[p] = unlike(1, f)
      finish(p)
    }
  }
  function finish(p) {
    if (kind0[p] === EMPTY && squareOf[p] >= 0) cSame[p] = Math.min(cSame[p], cEmpty[p]) // the reference may have been taken in shadow
    if (blurry[p]) cSame[p] = Math.min(cSame[p], kind0[p] === WHITE ? cWhite[p] : kind0[p] === BLACK ? cBlack[p] : squareOf[p] >= 0 && kind0[p] === EMPTY ? cEmpty[p] : 0)
  }
  // More tolerant costs, to follow the game while hands keep moving over the board
  function loosen() {
    const { ref, empty } = tables
    for (let p = 0; p < n; p++) {
      if (!visible[p] || !reach[p]) continue
      if (cSame[p] > 0.3) cSame[p] = costOf(ref, p, 0.6)
      // A square never seen empty is only a guess: do not hold much against it
      cEmpty[p] = seenEmpty[p] ? cEmpty[p] > 0.3 ? costOf(empty, p, 0.6) : cEmpty[p] : costOf(empty, p, 6) * 0.5
      finish(p)
    }
    hideCovered()
  }
  // Near a hand or a sign drawn over the video nothing can be trusted: leave out whatever is mostly surrounded by it
  const sums = new Int32Array((gw + 1) * (gh + 1))
  function hideCovered() {
    const w = gw + 1, R = Math.max(2, Math.round(Math.sqrt(area) * 0.4))
    for (let r = 0, p = 0; r < gh; r++) for (let c = 0, row = 0; c < gw; c++, p++) {
      if (!visible[p] || reach[p] && squareOf[p] >= 0 && Math.min(cSame[p], cEmpty[p], cWhite[p], cBlack[p]) > 0.6) row++
      sums[(r + 1) * w + c + 1] = sums[r * w + c + 1] + row
    }
    for (let r = 0, p = 0; r < gh; r++) for (let c = 0; c < gw; c++, p++) {
      if (!visible[p]) continue
      const a = Math.max(0, r - R), b = Math.min(gh, r + R + 1), l = Math.max(0, c - R), e = Math.min(gw, c + R + 1)
      if (sums[b * w + e] - sums[a * w + e] - sums[b * w + l] + sums[a * w + l] > (b - a) * (e - l) * 0.4) {
        visible[p] = 0
        cSame[p] = cEmpty[p] = cWhite[p] = cBlack[p] = cShade[p] = 0
      }
    }
  }

  // Cost of explaining the image with these pieces, in squares
  const costAt = (p, pieces) => readCost(p, lookAt(p, pieces))
  // Which cost counts for this sample. It depends on the pieces only, not on the picture, so track() can remember it
  function lookAt(p, pieces) {
    const k = kind1[p]
    if (squareOf[p] < 0 && k === EMPTY && kind0[p] === EMPTY) return 0
    if (k === kind0[p] && owner1[p] === owner0[p]) return k === EDGE ? 2 : 1
    if (k === EMPTY) return unseen[p] ? kind0[p] === EDGE ? 2 : 1 : 3 // unseen: neither for nor against
    if (k === WHITE) return 4
    if (k === BLACK) return 5
    return pieces[owner1[p]].color === 'w' ? 6 : 7
  }
  function readCost(p, look) {
    switch (look) {
      case 1: return cSame[p]
      case 2: return cSame[p] / 2
      case 3: return cEmpty[p]
      case 4: return cWhite[p]
      case 5: return cBlack[p]
      case 6: return Math.min(cEmpty[p], cWhite[p]) / 2
      case 7: return Math.min(cEmpty[p], cBlack[p]) / 2
    }
    return 0
  }
  function cost(pieces) {
    render(pieces, kind1, owner1)
    let sum = 0
    for (let p = 0; p < n; p++) if (reach[p]) sum += costAt(p, pieces)
    return sum / area
  }
  // Same as cost(after), but only revisits the samples a move can alter
  const mark = new Int32Array(n)
  let round = 0
  function costAfter(before, after, base) {
    round++
    const region = []
    for (let s = 0; s < 64; s++) {
      if (before[s]?.type === after[s]?.type && before[s]?.color === after[s]?.color) continue
      for (const pc of [before[s], after[s]]) if (pc) for (const p of shape(pc.type, s).outer) if (mark[p] !== round) { mark[p] = round; region.push(p) }
    }
    let sum = 0
    kind1.set(kind0); owner1.set(owner0)
    for (const p of region) { sum -= costAt(p, before); kind1[p] = EMPTY; owner1[p] = -1 }
    for (const s of order) {
      const pc = after[s]
      if (!pc) continue
      const { core, outer } = shape(pc.type, s), k = pc.color === 'w' ? WHITE : BLACK
      for (const p of outer) if (mark[p] === round) { kind1[p] = EDGE; owner1[p] = s }
      for (const p of core) if (mark[p] === round) { kind1[p] = k; owner1[p] = s }
    }
    for (const p of region) sum += costAt(p, after)
    return base + sum / area
  }

  // Mean cost of each explanation in the core of the square, leaving out what other pieces cover
  function squareCosts(s, type, skip, shift = 0) {
    const { core } = shape(type, s), r = [0, 0, 0, 0]
    let c = 0, shade = 0
    for (const q of core) {
      const p = q + shift
      if (!visible[p] || skip?.[p] || (owner0[p] >= 0 && owner0[p] !== s) || (owner1[p] >= 0 && owner1[p] !== s)) continue
      c++; r[0] += cSame[p]; r[1] += cEmpty[p]; r[2] += cWhite[p]; r[3] += cBlack[p]; shade += cShade[p]
    }
    return { seen: c / core.length, shade: shade / c, same: r[0] / c, by: [r[1] / c, 0, r[2] / c, r[3] / c] }
  }
  const kindOf = pc => !pc ? EMPTY : pc.color === 'w' ? WHITE : BLACK

  // A hand often pushes a neighbour inside its own square: the square is not empty if its piece
  // shows up off centre, clearly closer to its colour than to the empty board.
  const reachStep = Math.round(Math.sqrt(area) * 0.15), nudges = [reachStep, -reachStep, reachStep * gw, -reachStep * gw]
  const pushes = [1, 2].flatMap(k => [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, y]) => k * reachStep * (x + y * gw)))
  const pushed = (s, pc) => pushes.some(d => {
    const c = squareCosts(s, pc.type, null, d)
    return c.seen > 0.5 && c.by[kindOf(pc)] < 0.35 && c.by[EMPTY] - c.by[kindOf(pc)] > 0.3
  })

  // Squares whose content seems to have changed: Map square -> {to: what it looks like, gain, sure: not as much like the side it had}
  function readChanges(pieces, min) {
    owner1.fill(-1)
    const out = new Map()
    for (let s = 0; s < 64; s++) {
      const old = kindOf(pieces[s]), c = squareCosts(s, pieces[s]?.type ?? 'p')
      if (c.seen < 0.4) continue
      const to = [EMPTY, WHITE, BLACK].filter(k => k !== old).sort((a, b) => c.by[a] - c.by[b])[0]
      if (c.same - c.by[to] > min && !(to === EMPTY && pushed(s, pieces[s]))) out.set(s, { to, gain: c.same - c.by[to], shade: c.shade, sure: !old || c.by[old] - c.by[to] > 0.1 })
    }
    return out
  }

  // Changes a hypothesis does not explain. What a moved piece used to hide, or hides now, is not
  // evidence, so its surroundings are left out with a generous margin.
  const wide = {}
  function unexplained(best, before, changes) {
    const near = new Uint8Array(n)
    for (const s of best.squares) for (const p of wide[s] ??= raster(silhouette(project, 'q', s, 1.6))) near[p] = 1
    owner1.fill(-1)
    const out = []
    for (const [s, x] of changes) {
      if (best.squares.includes(s)) continue
      const c = squareCosts(s, before[s]?.type ?? 'p', near)
      if (c.seen > 0.25) out.push([s, { ...x, gain: Math.min(x.gain, c.same - c.by[x.to]) }])
    }
    return out
  }

  // Checks a hypothesis square by square. Every square that changes must fit.
  function verify(before, after, strict) {
    render(after, kind1, owner1)
    let sum = 0, worst = Infinity, hidden = 0
    const squares = [], gains = new Map()
    for (let s = 0; s < 64; s++) {
      const a = kindOf(before[s]), b = kindOf(after[s])
      if (a === b) continue
      squares.push(s)
      const c = squareCosts(s, (after[s] ?? before[s]).type)
      if (c.seen < 0.2) { hidden++; continue } // covered: neither for nor against
      if (c.seen > 0.4 && c.same < 0.05 && (strict || c.by[b] > 0.15)) return null // in plain view and it looks exactly as before
      let g = c.same - c.by[b], gap = c.by[b] - c.by[EMPTY]
      // A piece off centre, or corners a few pixels off: look for it around the middle too
      if (b !== EMPTY && g < 0.4) for (const d of nudges) {
        const near = squareCosts(s, after[s].type, null, d)
        if (near.seen > 0.5 && near.same - near.by[b] > g) { g = near.same - near.by[b]; gap = near.by[b] - near.by[EMPTY] }
      }
      // The captured piece is gone but nothing has landed yet: too soon to say who captures
      if (b !== EMPTY && gap > 0.1) return null
      gains.set(s, g); sum += g; worst = Math.min(worst, g < 0 ? g * c.seen : g) // half covered: counts less against
    }
    return hidden * 2 > squares.length ? null : { sum, worst, squares, gains }
  }

  // --- Does the board still show this position? ---
  // Everything else compares with looks learnt on the way, and a wrong move teaches a wrong look. This uses only
  // what was learnt on the starting position. A square is against the position when another content fits it better.
  const AGAINST = 0.35, PLAIN = 0.2 // lead that counts as against, and lead that counts as seen for sure
  const HOLD = 4000, LATE = 1500 // ms: how long it has to last, and how long after a move it still blames that move
  let start = null // looks of the first position: { empty, ref, model }
  let shown = null, count = [], warnedPly = null // side on each square, [time, moves] pairs, last answer
  const against = new Array(64).fill(null) // { t, ply } since when, and the moves there were just before
  const touched = new Array(64).fill(null) // { t, ply, seen } the last move that changed the square
  const changedAt = new Float64Array(64), lookedLike = Array.from({ length: 64 }, () => [-1, -1, -1, -1])
  function mismatch(t) {
    if (!start || t - firstT < 1000) { start = { empty: empty.slice(), ref: ref.slice(), model }; return [] }
    const pieces = boardOf(chess), kinds = pieces.map(kindOf), moves = history.length, light = [0, 0, 0], f = [0, 0, 0]
    const before = count.length ? count.at(-1)[1] : 0
    if (shown) for (let s = 0; s < 64; s++) if (kinds[s] !== shown[s]) {
      touched[s] = moves >= before && moves ? { t, ply: Math.min(before, moves - 1), seen: lookedLike[s][kinds[s]] > changedAt[s] } : null
      changedAt[s] = t; against[s] = null
    }
    shown = kinds
    if (moves !== before || !count.length) count.push([t, moves])
    for (let ch = 0; ch < 3; ch++) {
      const v = []
      for (let p = 0; p < n; p += 29) if (squareOf[p] >= 0 && visible[p]) v.push(cur[p * 3 + ch] - start.ref[p * 3 + ch])
      light[ch] = v.length ? median(v) : 0
    }
    render(pieces, kind1, owner1)
    let ply = Infinity
    for (let s = 0; s < 64; s++) {
      const { core } = shape(pieces[s]?.type ?? 'p', s), by = [0, 0, 0, 0]
      let c = 0
      for (const p of core) {
        if (!visible[p] || owner1[p] >= 0 && owner1[p] !== s) continue
        c++; f[0] = f[1] = f[2] = 0; feat(cur, p, f, light)
        by[EMPTY] += toCost(diff(cur, start.empty, p, light), shift, 0.6); by[WHITE] += unlike(0, f, start.model); by[BLACK] += unlike(1, f, start.model)
      }
      if (c < core.length / 2) continue
      const [best, second] = [EMPTY, WHITE, BLACK].sort((a, b) => by[a] - by[b]), k = kinds[s]
      if (by[second] - by[best] >= PLAIN * c) lookedLike[s][best] = t
      const lead = (by[k] - by[k === best ? second : best]) / c
      if (lead <= AGAINST) { against[s] = null; if (lead < -PLAIN) touched[s] = null; continue }
      const a = against[s] ??= { t, ply: count.findLast(([when]) => when <= t - LATE)?.[1] ?? 0 }, own = touched[s]
      if (t - a.t < HOLD) continue
      // The square never showed what a recorded move put there: that move is in doubt
      if (own && a.t <= own.t + LATE && (!fast || !own.seen)) ply = Math.min(ply, own.ply)
      // With hands over the board the record is always a little behind, so only a calm reader takes the rest as wrong
      else if (!fast) ply = Math.min(ply, a.ply, moves)
    }
    const news = ply < (warnedPly ?? Infinity)
    warnedPly = ply < Infinity ? news ? ply : warnedPly : null
    return ply < Infinity && news ? [{ type: 'mismatch', ply, t }] : []
  }

  // --- Bucle ---
  const history = []
  let state = null, stableSince = 0, lastEval = -Infinity
  const since = new Map() // when each square started to look different
  // Weak readings older than the last accepted move, with their strength then: neither a reply nor a pending move
  const old = new Map()
  const calm = new Map() // clear readings on a still board: a hand may cover them later, but they still need explaining
  const stale = (s, x) => old.has(s) && x.gain < Math.min(0.45, old.get(s) + 0.12)
  let strongKey = '', strongSince = 0
  let firstT = 0, twoKey = ''
  let pending = false // after play(): the next still board is the reference
  let clean = null // the empty squares as they looked before the first of several typed moves
  let still = null // the last calm picture, unless the position has changed since without calm
  let blocked = null // undone move, not repeated until the board changes
  let seen = [], warned = new Set()
  const past = [] // referencias anteriores, para undo()

  const quietFor = (squares, t) => {
    let c = 0, moving = 0
    for (const s of squares) for (const p of shape('p', s).core) { c++; if (t - changed[p] < DWELL_BUSY) moving++ }
    return moving / c < 0.15
  }

  function remember() {
    past.push({ ref: ref.slice(), empty: empty.slice(), unseen: unseen.slice(), blurry: blurry.slice() })
    if (past.length > 12) past.shift()
  }
  function adopt(whole, keep) {
    for (let p = 0; p < n; p++) {
      if (keep?.[p]) continue
      // With a hand over the board, learn only what fits the position
      {
        const k = kind1[p], same = k === kind0[p] && owner1[p] === owner0[p]
        const c = same ? cSame[p] : k === EMPTY ? cEmpty[p] : k === WHITE ? cWhite[p] : k === BLACK ? cBlack[p] : 0
        if (!whole && (!visible[p] || c > 0.5)) continue
        blurry[p] = c > 0.5 ? 1 : 0
      }
      for (let i = 0; i < 3; i++) ref[p * 3 + i] = cur[p * 3 + i]
    }
    render(boardOf(chess), kind0, owner0)
    learnEmpty()
    seen = []; warned = new Set(); blocked = null; twoKey = ''; pending = false
  }

  function accept({ moves, squares }, t, whole, keep, changes) {
    const events = [], onset = Math.min(...squares.map(s => since.get(s) ?? t))
    if (!whole) still = null
    clean = null
    old.clear(); calm.clear()
    for (const [s, x] of changes) if (!squares.includes(s) && since.get(s) < onset) old.set(s, x.gain)
    for (const s of squares) since.delete(s)
    for (const m of moves) {
      remember()
      const mv = chess.move({ from: m.from, to: m.to, promotion: 'q' })
      history.push({ san: mv.san, from: mv.from, to: mv.to, t })
      events.push({ type: 'move', san: mv.san, from: mv.from, to: mv.to, fen: chess.fen(), t })
    }
    render(boardOf(chess), kind1, owner1)
    adopt(whole, keep)
    return events
  }

  const same = (a, b) => a && b && a.from === b.from && a.to === b.to
  const legal = () => chess.moves({ verbose: true }).filter(m => !m.promotion || m.promotion === 'q')

  // Scores candidates [{moves, after}] and decides
  function rank(before, cands, changes, base, dwell = 0) {
    // The longer the board stays calm, the less evidence is needed
    const minSum = dwell >= DWELL_WEAK ? 0.25 : MIN_SUM, minWorst = dwell >= DWELL_DOUBT ? -0.35 : MIN_WORST
    for (const c of cands) c.cost = costAfter(before, c.after, base)
    cands.sort((a, b) => a.cost - b.cost)
    const good = []
    for (const c of cands.slice(0, 6)) {
      const v = verify(before, c.after)
      if (v) v.sum += base - c.cost
      if (!v || v.sum < minSum * c.moves.length || v.worst < minWorst) continue
      if (v.worst < MIN_WORST && Math.max(...v.gains.values()) < 0.4) continue
      // Nothing that clearly changed may stay unexplained
      const clash = [...changes].filter(([s]) => v.squares.includes(s)).concat(unexplained(v, before, changes))
      if (clash.some(([s, x]) => x.gain > 0.42 && x.sure && !stale(s, x) && kindOf(c.after[s]) !== x.to && (v.gains.get(s) ?? 0) < Math.min(0.35, x.gain - 0.25)
        && !(x.to === BLACK && !c.after[s] && x.shade < 0.4))) { c.denied = true; continue }
      good.push(Object.assign(c, v))
    }
    if (!good.length) return null
    const twins = twinsOf(good[0], before, cands)
    const rival = cands.find(c => c !== good[0]), likely = cands.find((c, i) => c !== good[0] && !c.denied && (i > 5 || !tells(before, good[0].after, c.after, 0.3)))
    const other = good[1]
    return { best: good[0], twins, clean: other ? other.cost - good[0].cost : 1, margin: likely ? likely.cost - good[0].cost : 1, raw: rival ? rival.cost - good[0].cost : 1, options: twins.length ? [good[0], ...twins] : good.filter(c => c.cost - good[0].cost < MIN_MARGIN) }
  }

  // Other pieces that could have landed on the same square, when the origin is hidden or unclear
  function twinsOf(best, before, cands) {
    if (best.moves.length > 1 || best.squares.length === 4) return [] // castling shows in four squares
    const [m] = best.moves
    const unclear = (c, limit) => { const g = c.gains.get(index(c.moves[0].from)); return g === undefined || (limit < 0 ? g > limit : g < limit) }
    // Two pieces that explain the same landing about equally well
    const close = cands.filter(c => c !== best && c.moves[0].to === m.to && c.cost - best.cost < MIN_MARGIN && !tells(before, best.after, c.after, 0.5))
    if (close.length || !unclear(best, 0.1)) return close
    return cands.filter(c => {
      if (c === best || c.moves[0].to !== m.to) return false
      const v = verify(before, c.after, true)
      const g0 = best.gains.get(index(m.from))
      return v && unclear({ ...c, gains: v.gains }, g0 === undefined ? -0.35 : Math.max(-0.35, g0 - 0.25))
    })
  }

  // A rook leaving its corner, or landing next to the king, may be the first half of castling
  function maybeCastling({ moves: [m], squares }) {
    const rights = chess.getCastlingRights(m.color), row = m.color === 'w' ? '1' : '8'
    if (m.piece !== 'r' || m.to[1] !== row || squares.length > 2) return false
    // With the king plainly at home, only the rook's castling square leaves a doubt
    const king = squareCosts(index('e' + row), 'k')
    if (!'fd'.includes(m.to[0]) && king.seen > 0.4 && king.same < 0.15) return false
    return rights.k && m.from === 'h' + row || rights.q && m.from === 'a' + row
  }

  // Size, in squares, of the largest connected patch of samples that differ
  const blob = new Uint8Array(n), stack = new Int32Array(n)
  function largestBlob(differs) {
    for (let p = 0; p < n; p++) blob[p] = squareOf[p] >= 0 && differs(p) ? 1 : 0
    let best = 0
    for (let q = 0; q < n; q++) {
      if (!blob[q]) continue
      let top = 1, size = 0
      stack[0] = q; blob[q] = 0
      while (top) {
        const p = stack[--top]
        size++
        for (const d of [1, -1, gw, -gw]) if (blob[p + d]) { blob[p + d] = 0; stack[top++] = p + d }
      }
      best = Math.max(best, size)
    }
    return best / area
  }

  const isVisible = s => { let c = 0; const { core } = shape('p', s); for (const p of core) c += visible[p]; return c > core.length * 0.7 }

  // A settled board already contradicted this position, so accepting it would invent the order
  const denies = pieces => seen.some(m => [...m].some(([s, x]) => x.to !== EMPTY && kindOf(pieces[s]) !== x.to))

  // --- Following several possible games at once ---
  // In fast games a hand is nearly always over the board. Instead of waiting for calm, every likely
  // sequence of legal moves gathers evidence from the squares in view, and a move is accepted
  // when all the games that still fit agree on it.
  const SWITCH = 1, LEAD = 3, WIDTH = 60, DEPTH = 20, FAR = 15, GAIN = 0.06
  let games = [], root = null
  const pathOf = g => { const path = []; for (; g !== root; g = g.parent) path.unshift(g); return path }
  const codes = pieces => pieces.map(pc => pc ? pc.color + pc.type : '')
  // Every game has one object, however it was reached
  const nextOf = g => g.next ??= movesOf(g).map(x => g.takes?.find(y => y.from === x.from && y.to === x.to) ?? x)
  const takesOf = g => g.next ? g.next.filter(x => x.to === g.to) : g.takes ??= movesOf(g, g.to) // captures on the square just reached
  // Moves people rarely make need more evidence: when the picture cannot tell, the ordinary move wins
  function unusual(x) {
    const g = x.parent, mine = g !== root && g.parent !== root ? g.parent : null
    const back = mine && mine.to === x.from && mine.from === x.to ? 1 : 0
    if (g.code[x.to] || x.squares.length > 2 || g.code.filter(Boolean).length <= 20) return back
    const file = x.to % 8, edge = file === 0 || file === 7
    switch (g.code[x.from][1]) {
      case 'k': return back + 1.5
      case 'r': return back + 0.7
      case 'n': return back + (edge ? 0.5 : 0)
      case 'p': return edge || file === 5 ? 0.3 : 0
    }
    return back
  }
  function restart() { const pieces = boardOf(chess); root = rootGame(chess.fen(), pieces, codes(pieces)); games = [root] }
  // Keep the look of what is in plain view up to date: light and focus change slowly, and a square that
  // was never seen empty has to be learnt after its piece leaves
  const moved = new Float64Array(n).fill(-Infinity), busy2 = new Uint8Array(n)
  let learntAt = 0
  function refresh(t) {
    busy2.fill(0)
    for (const g of games) if (g.score < LEAD) for (let s = 0; s < 64; s++) if (g.code[s] !== root.code[s])
      for (const pc of [g.pieces[s], root.pieces[s]]) if (pc) for (const p of shape(pc.type, s).outer) busy2[p] = 1
    for (let p = 0; p < n; p++) {
      if (!reach[p] || t - changed[p] < 1000) continue
      if (cSame[p] <= 0.3) {
        const k = blurry[p] ? 1 : 0.1
        for (let i = p * 3; i < p * 3 + 3; i++) ref[i] += (cur[i] - ref[i]) * k
        blurry[p] = 0
      } else if (t - moved[p] < 6000 && !busy2[p]) {
        for (let i = p * 3; i < p * 3 + 3; i++) ref[i] = cur[i]
        blurry[p] = 1
        cSame[p] = 0
      }
    }
    if (t - learntAt < 1000) return
    learntAt = t
    learnLooks(cur, p => visible[p] && !busy2[p] && cSame[p] < 0.3)
  }
  const now = new Float32Array(n) // what each sample costs with the accepted position
  const over = new Float64Array(n * 8) // for each sample and look, how much more than that it costs, weighted
  const plans = new Map() // squares that differ -> the entries of `over` to add up
  let known = new Map(), plannedFor = ''
  // Difference in cost, in squares, between the accepted position and one that differs from it in these squares
  function extra(pieces, code) {
    const list = []
    for (let s = 0; s < 64; s++) if (code[s] !== root.code[s]) list.push(s)
    if (!list.length) return 0
    const key = list.map(s => s + code[s]).join()
    if (known.has(key)) return known.get(key)
    let plan = plans.get(key)
    if (!plan) plans.set(key, plan = planOf(list, pieces))
    let sum = 0
    for (let i = 0; i < plan.length; i++) sum += over[plan[i]]
    known.set(key, sum / area)
    return sum / area
  }
  const region = new Int32Array(n), boxes = {}
  // Rows and columns a piece covers: [top, bottom, left, right]
  const boxOf = (type, s) => boxes[type + s] ??= shape(type, s).outer.reduce((b, p) => [Math.min(b[0], p / gw | 0), Math.max(b[1], p / gw | 0), Math.min(b[2], p % gw), Math.max(b[3], p % gw)], [gh, 0, gw, 0])
  function planOf(list, pieces) {
    round++
    let size = 0
    const areas = []
    for (const s of list) for (const pc of [root.pieces[s], pieces[s]]) {
      if (!pc) continue
      const { outer } = shape(pc.type, s)
      areas.push(boxOf(pc.type, s))
      for (let i = 0; i < outer.length; i++) { const p = outer[i]; if (mark[p] !== round) { mark[p] = round; region[size++] = p; kind1[p] = EMPTY; owner1[p] = -1 } }
    }
    for (const s of order) {
      const pc = pieces[s]
      if (!pc) continue
      const a = boxOf(pc.type, s)
      if (!areas.some(b => a[0] <= b[1] && b[0] <= a[1] && a[2] <= b[3] && b[2] <= a[3])) continue
      const { core, outer } = shape(pc.type, s), k = pc.color === 'w' ? WHITE : BLACK
      for (let i = 0; i < outer.length; i++) { const p = outer[i]; if (mark[p] === round) { kind1[p] = EDGE; owner1[p] = s } }
      for (let i = 0; i < core.length; i++) { const p = core[i]; if (mark[p] === round) { kind1[p] = k; owner1[p] = s } }
    }
    const plan = new Int32Array(size)
    for (let i = 0; i < size; i++) plan[i] = region[i] * 8 + lookAt(region[i], pieces)
    return plan
  }
  // The same for a single square
  const alone = new Map()
  function single(s, pc, code) {
    if (code === root.code[s]) return 0
    const key = s + code
    if (alone.has(key)) return alone.get(key)
    const pieces = root.pieces.slice(), c = root.code.slice()
    pieces[s] = pc; c[s] = code
    const v = extra(pieces, c)
    alone.set(key, v)
    return v
  }
  let firstMove = null, firstSince = 0, edge = 0, steps = 0
  let heard = false // nobody hears the questions of the reader that is not in charge
  let asked = null // the games behind the last question, until it is answered
  function track(t, busy) {
    known = new Map(); alone.clear()
    render(root.pieces, kind1, owner1)
    for (let p = 0; p < n; p++) {
      now[p] = reach[p] ? costAt(p, root.pieces) : 0
      for (let look = 0; look < 8; look++) over[p * 8 + look] = visible[p] ? (readCost(p, look) - now[p]) * weight[p] : 0
    }
    if (plannedFor !== root.code.join() || plans.size > 20000) { plans.clear(); plannedFor = root.code.join() }
    const score = new Map(games.map(g => [g, g.score])), all = [...games]
    const fade = 0.99 // old evidence fades; what each move costs does not
    for (const g of games) g.fit *= fade
    for (const g of games) g.cost = extra(g.pieces, g.code)
    // Moves that explain the picture better than g. In a quick exchange the pieces taken are never seen
    // on the square: follow it to the end while every capture leaves its square empty.
    const grow = (g, from, steps) => {
      for (const x of steps > 1 ? takesOf(g) : nextOf(g)) {
        if (score.has(x)) continue
        const left = x.from, arrived = single(left, null, '') - single(left, g.pieces[left], g.code[left])
        let guess = 0
        if (steps === 1) for (let i = 0; i < x.squares.length; i++) { const s = x.squares[i], c = x.codes[i]; guess += single(s, PIECES[c], c) - single(s, g.pieces[s], g.code[s]) }
        else for (let s = 0; s < 64; s++) if (x.code[s] !== from.code[s]) guess += single(s, x.pieces[s], x.code[s]) - single(s, from.pieces[s], from.code[s])
        if (guess <= -GAIN) {
          x.cost = extra(x.pieces, x.code)
          if (x.cost < from.cost - GAIN) { x.fit = from.fit; x.prior = from.prior + SWITCH + unusual(x) + 1.5 * (steps - 1); all.push(x); continue }
        }
        if (steps < 4 && score.get(from) < LEAD && arrived < 0.02) grow(x, from, steps + 1)
      }
    }
    for (const g of games) if (g === root || pathOf(g).length < DEPTH) grow(g, g, 1)
    // A game also fits as well as the one it continues did until now
    const until = new Map(all.map(g => [g, g.fit]))
    for (const g of all) {
      if (g !== root && until.has(g.parent)) g.fit = Math.min(g.fit, until.get(g.parent))
      g.fit += g.cost
      g.score = g.fit + g.prior
    }
    all.sort((a, b) => a.score - b.score)
    const best = all[0], low = best.score, places = new Set()
    for (const g of all) { g.score -= low; g.fit -= low }
    // The same position in another order: only the order that fits best stays
    games = all.filter(g => {
      const { place } = g
      if (g !== root && (places.size >= WIDTH || g.score > FAR || places.has(place))) return false
      places.add(place)
      return true
    })
    debug?.({ maps: { gw, gh, raw, cSame, cEmpty, visible, kind0, gain }, t, games: games.slice(0, 5).map(g => (pathOf(g).map(x => x.move.san).join(' ') || '-') + ' ' + g.score.toFixed(1) + '/' + g.cost.toFixed(2)) })
    if (best === root) return []
    const path = pathOf(best)
    if (!busy && path.length < 3) return []
    const first = path[0], rival = games.find(g => pathOf(g)[0] !== first)
    if (same(first.move, blocked)) return [] // the undone move is still on the board
    if (first !== firstMove) { firstMove = first; firstSince = t; edge = steps = 0 }
    if (rival) { edge += rival.cost - best.cost; steps++ }
    // A move that the same game takes back later leaves nothing to see: there is no proof of it
    if (first.squares.every(s => best.code[s] === root.code[s])) return []
    // Never against what one of its squares shows right now
    for (let s = 0; s < 64; s++) if (first.code[s] !== root.code[s] && first.code[s] === best.code[s] && single(s, first.pieces[s], first.code[s]) > 0.05) return []
    // The longer the same move stays ahead, the smaller the lead it needs
    if (rival && rival.score < Math.max(2, LEAD - (t - firstSince) / 1000 * 0.4)) return []
    // Ahead only by a little, all the time: that is how a constant error looks, so ask
    const other = rival && pathOf(rival)[0]
    if (other && !same(other.move, blocked) && edge / steps < 0.2) {
      const options = [first, other].map(g => g.move.san), key = [...options].sort().join()
      if (!heard || warned.has(key)) return []
      warned.add(key)
      asked = [first, other]
      return [{ type: 'ambiguous', options, t }]
    }
    return commit(first, best, t)
  }
  const differ = (a, b, s) => a[s]?.type !== b[s]?.type || a[s]?.color !== b[s]?.color
  const around = (a, b, visit) => { for (let s = 0; s < 64; s++) if (differ(a, b, s)) for (const pc of [a[s], b[s]]) if (pc) for (const p of shape(pc.type, s).outer) visit(p) }
  // The accepted position changes with the board half covered: only what fits it in plain view gives a new look
  function settle(before, after, t, later) {
    render(after, kind1, owner1)
    around(before, after, p => {
      const c = !visible[p] || later?.[p] ? 1 : kind1[p] === EMPTY ? cEmpty[p] : kind1[p] === WHITE ? cWhite[p] : kind1[p] === BLACK ? cBlack[p] : 0
      if (differ(before, after, squareOf[p])) moved[p] = t // never the neighbours: another move may be happening there
      blurry[p] = c > 0.5 ? 1 : 0
      if (c <= 0.5) for (let i = p * 3; i < p * 3 + 3; i++) ref[i] = cur[i]
    })
    render(after, kind0, owner0)
    learnEmpty()
    seen = []; warned = new Set(); blocked = null; twoKey = ''; pending = false
    since.clear(); old.clear(); calm.clear()
  }
  // The accepted position moves on to g: keep only the games that go through it
  function advance(g, fallback) {
    const line = games.filter(x => x !== root && pathOf(x)[0] === g)
    root = g
    if (!line.includes(g)) { line.unshift(g); g.score = FAR; g.fit = fallback.fit + FAR; g.prior = fallback.prior }
    games = line
  }
  function commit(g, best, t) {
    asked = null
    remember()
    const mv = chess.move({ from: g.move.from, to: g.move.to, promotion: 'q' })
    history.push({ san: mv.san, from: mv.from, to: mv.to, t })
    // What the following moves changed is not the look of this one
    const later = new Uint8Array(n)
    around(best.pieces, g.pieces, p => { later[p] = 1 })
    settle(root.pieces, g.pieces, t, later)
    advance(g, best)
    return [{ type: 'move', san: mv.san, from: mv.from, to: mv.to, fen: chess.fen(), t }]
  }

  // On a calm board the strict rules decide. When hands leave no calm, the games being followed do.
  let lastCalm = 0
  function evaluate(t, moving) {
    const events = calmRules(t, moving)
    if (t - firstT < 1000) { lastCalm = t; root = null; return events }
    if (events.some(e => e.type === 'move')) {
      const m = history.at(-1)
      const g = root && events.length === 1 && games.find(x => x !== root && x.parent === root && x.move.from === m.from && x.move.to === m.to)
      if (g) advance(g, g); else restart()
      return events
    }
    if (events.length || !fast) return events
    if (!root) restart()
    loosen()
    refresh(t)
    return track(t, t - lastCalm > 2500)
  }

  function calmRules(t, moving) {
    const before = boardOf(chess)
    const changes = readChanges(before, 0.15)
    const dwell = state === 'stable' ? t - stableSince : 0
    if (blocked && dwell >= DWELL_MOVE) {
      const v = verify(before, blocked.after)
      const strong = [...changes].filter(([, x]) => x.gain > 0.45).map(([s]) => s)
      blocked.known ??= new Set(changes.keys())
      if (!v || v.sum < MIN_SUM / 2 || strong.some(s => !blocked.known.has(s) && !v.squares.includes(s))) blocked = null
    }
    // A hand passing over a square does not make its old reading new
    if (state === 'stable') for (const s of since.keys()) if (!changes.has(s) && isVisible(s)) { since.delete(s); old.delete(s) }
    for (const s of changes.keys()) if (!since.has(s)) since.set(s, t)
    // A hand looks like neither board nor pieces, or covers more than any move can
    const unknown = largestBlob(p => Math.min(cSame[p], cEmpty[p], cWhite[p], cBlack[p]) > 0.6)
    const hand = unknown > 1 || largestBlob(p => cSame[p] > 0.4) > 2.5
    if (state === 'stable') for (const s of calm.keys()) if (isVisible(s) && !changes.has(s)) calm.delete(s)
    if (dwell >= DWELL_WEAK && !hand) for (const [s, x] of changes) if (x.gain > 0.35 && x.to !== EMPTY && !stale(s, x)) calm.set(s, x)
    if (dwell >= DWELL_MOVE && !hand) { lastCalm = t; (still ??= cur.slice()).set(cur) }
    const base = cost(before)
    // Squares with differences, even if what is on them is unknown
    const touched = new Float32Array(64)
    for (let p = 0; p < n; p++) if (squareOf[p] >= 0) touched[squareOf[p]] += cSame[p] / area
    const worst = Math.max(...touched)
    // The first frame is often blurred: take the reference again during startup
    if (t - firstT < 1000) {
      if (dwell >= DWELL_MOVE) calibrate()
      return []
    }
    if (worst < 0.08) {
      root = null
      if (dwell >= DWELL_SEEN && !changes.size) { seen = []; warned = new Set() }
      // Calm and unchanged board: refresh the reference (light, blurred first frame)
      if (dwell >= DWELL_SEEN && !changes.size && !blocked) {
        render(before, kind1, owner1)
        adopt(true)
      }
      return []
    }
    const cands = []
    for (const m of legal()) {
      chess.move(m); cands.push({ moves: [m], after: boardOf(chess), blocked: same(m, blocked) }); chess.undo()
    }
    const r = rank(before, cands, changes, base, dwell)
    if (!r && !changes.size) return []
    if (blocked && cands[0].blocked) return [] // the undone move is still on the board
    debug?.({ maps: { gw, gh, raw, cSame, cEmpty, visible, kind0, gain }, t, state, moving, dwell, unknown, base, top: cands.slice(0, 3).map(c => c.moves[0].san + ' ' + c.cost.toFixed(2)), tops: cands.slice(0, 2).map(c => { const v = verify(before, c.after); return v && [...v.gains].map(([s, g]) => name(s) + g.toFixed(2)).join(' ') }), best: r && [r.best.moves[0].san, r.best.sum, r.best.worst, r.margin], changes: [...changes].map(([s, x]) => name(s) + 'e?wb'[x.to] + x.gain.toFixed(2) + (x.to === BLACK ? '~' + x.shade.toFixed(2) : '')).join(' ') })
    // With movement elsewhere, a much larger lead is needed
    const clear = r => r.best.sum > 0.7 && r.raw > 0.2 && r.best.worst > 0.3 && quietFor(r.best.squares, t)
    // Samples of other squares that seem to have changed too: maybe the next move, so do not absorb them
    const leftover = ({ best }) => {
      const keep = new Uint8Array(n)
      for (const s of changes.keys()) if (!best.squares.includes(s)) for (const p of shape('p', s).outer) keep[p] = 1
      for (const s of best.squares) for (const p of shape((best.after[s] ?? before[s]).type, s).outer) keep[p] = 0
      return keep
    }
    // Something else changed as well: the move may be half done (castling), so give it time.
    // If it could be another move of the same side it never expires: accepting would skip it silently.
    const pendingChange = best => unexplained(best, before, changes)
      .some(([s, x]) => x.gain > 0.2 && !stale(s, x) && (t - since.get(s) < DWELL_WARN || x.to !== EMPTY && !before[s]
        && cands.some(c => c.moves[0].to === name(s) && kindOf(c.after[s]) === x.to && verify(before, c.after)?.worst > -0.3)))
    const residue = best => {
      const own = best.squares.filter(s => changes.has(s))
      return own.length > 0 && own.every(s => stale(s, changes.get(s)))
    }
    const covered = best => [...calm.keys()].every(s => best.squares.includes(s))
    const doubt = r && denies(r.best.after)
    // In calm, rivals that contradict what a square shows do not count
    const wins = r => r.margin >= MIN_MARGIN && r.raw > -0.1 || dwell >= DWELL_WEAK && r.raw > (dwell >= DWELL_DOUBT ? -0.25 : -0.1) && r.clean >= 0.2 && (r.best.worst > 0.15 || dwell >= DWELL_DOUBT)
    if (r && !r.twins.length && wins(r) && base > r.best.cost
      && (dwell >= DWELL_DOUBT || !maybeCastling(r.best) && r.best.worst >= MIN_WORST) && (!doubt || dwell >= DWELL_DOUBT && !hand) && !pendingChange(r.best) && !residue(r.best)) {
      const firm = r.margin > 0.15 && r.best.worst > 0.1
      if (dwell >= (firm ? DWELL_MOVE : DWELL_WEAK) && !hand) return accept(r.best, t, true, leftover(r), changes)
      if (dwell < DWELL_MOVE && clear(r) && covered(r.best)) return accept(r.best, t, false, null, changes)
    }
    const strong = [...changes].filter(([, x]) => x.gain > 0.3)
    const placed = strong.filter(([, x]) => x.to !== EMPTY)
    const key = strong.map(([s, x]) => s + ':' + x.to).join()
    if (key !== strongKey) { strongKey = key; strongSince = t }
    if (!r && placed.length && strong.length > 2) {
      const key = strongKey + (dwell >= DWELL_MOVE)
      if (key !== twoKey && (dwell >= DWELL_MOVE ? !hand : quietFor(strong.map(([s]) => s), t))) {
        twoKey = key
        const two = rankTwo(before, changes, base)
        if (two && two.margin >= MIN_MARGIN && !pendingChange(two.best) && !residue(two.best) && (dwell >= DWELL_MOVE || clear(two) && covered(two.best))) return accept(two.best, t, dwell >= DWELL_MOVE, leftover(two), changes)
        if (two) twoKey = '' // the pair is there but the hand is still close: look again
      }
    }
    // Pieces already placed that no move explains yet
    const settled = !hand && t - strongSince >= DWELL_SEEN && placed.length && quietFor(strong.map(([s]) => s), t)
    // Something left a square and something landed: a resting hand rarely looks like that
    if (settled && !r && strong.length > placed.length) seen.push(new Map(strong))
    // Back to the accepted position: whatever we saw was passing
    if (dwell >= DWELL_SEEN && seen.length) seen = seen.filter(m => [...m].some(([s, x]) => x.to !== EMPTY && (changes.has(s) || !isVisible(s))))
    if (dwell >= DWELL_MOVE && !hand && r && r.options.length > 1) {
      const options = r.options.map(c => c.moves[0].san), key = [...options].sort().join()
      if (dwell < DWELL_WARN || warned.has(key)) return []
      warned.add(key)
      return [{ type: 'ambiguous', options, t }]
    }
    if (!settled || t - strongSince < DWELL_WARN || r || blocked) return []
    if (!fast && key !== lookedFor) {
      lookedFor = key
      const fen = resync(before, changes, strong.length)
      if (fen) { arrive(fen, t); return [{ type: 'gap', fen, t }] }
    }
    const squares = strong.map(([s]) => name(s))
    if (warned.has(key)) return []
    warned.add(key)
    return [{ type: 'illegal', squares, t }]
  }

  // True if some square, in plain view for both, clearly shows position a and not position b
  function tells(before, a, b, limit) {
    const lead = view => {
      render(view, kind1, owner1)
      return a.map((pc, s) => {
        const ka = kindOf(pc), kb = kindOf(b[s])
        if (ka === kb) return 0
        const c = squareCosts(s, (pc ?? b[s]).type), as = k => k === kindOf(before[s]) ? c.same : c.by[k]
        return c.seen > 0.3 ? as(kb) - as(ka) : 0
      })
    }
    const one = lead(a), two = lead(b)
    return one.some((x, s) => x > limit && two[s] > limit)
  }

  // --- Moves that were missed: go to the position on the board and leave a gap ---
  const JUMP = 0.2 // smallest lead, in squares, over any other position that could be there
  const CLASH = 0.25 // a square that looks this much more like something else contradicts a position
  const UNCLEAR = 10 // squares; with more of them hidden or doubtful too much would be a guess
  const REACH = 6 // half moves; from farther away too many positions look the same
  let lookedFor = '', refused = null
  const places = fen => fen.split(' ')[0]
  // The next square towards the camera, or -1
  function nearer(s) {
    const x = s % 8, y = s >> 3, dx = eye[0] - x - 0.5, dy = eye[1] - y - 0.5, far = Math.max(Math.abs(dx), Math.abs(dy))
    const u = x + Math.round(dx / far), v = y + Math.round(dy / far)
    return u < 0 || u > 7 || v < 0 || v > 7 ? -1 : v * 8 + u
  }
  // The position the board shows if no other one is close, or null
  function resync(before, changes, changed) {
    owner1.fill(-1)
    const colours = before.map((pc, s) => {
      const x = changes.get(s), c = squareCosts(s, pc?.type ?? 'p')
      if (c.seen < 0.4 || (x ? x.gain < 0.3 || pc && x.to !== EMPTY : c.same > 0.3)) return null
      // A tall piece also shows over the square behind it
      if (x && x.to !== EMPTY && changes.get(nearer(s))?.to === x.to) return null
      return x ? ['', '', 'w', 'b'][x.to] : pc?.color ?? ''
    })
    if (colours.filter(c => c === null).length > UNCLEAR) return null
    const { boards, plies, done } = identify(chess.fen(), colours, REACH + 2)
    if (!boards.length || boards.length > 60) return null
    // More moves, and changes where nothing can be seen, are less likely
    const [best, rival] = boards.map((fen, i) => {
      const after = boardOf(new Chess(fen)), unseen = after.filter((pc, s) => colours[s] === null && pc?.color !== before[s]?.color).length
      return { fen, after, plies: plies[i], cost: cost(after) + 0.1 * (plies[i] - plies[0] + unseen) }
    }).sort((a, b) => a.cost - b.cost)
    // Alone only counts if the search got to look further than that
    if (!rival && done <= best.plies) return null
    // Pieces that go back and forth are only a way to make an impossible board legal
    if (best.plies > REACH || best.plies >= changed || places(best.fen) === refused || rival?.cost - best.cost < JUMP) return null
    return contradicted(before, best.after) ? null : best.fen
  }
  // True if some square in view looks clearly like something else than what this position has there
  function contradicted(before, after) {
    render(after, kind1, owner1)
    return after.some((pc, s) => {
      const c = squareCosts(s, pc?.type ?? 'p'), has = kindOf(pc), kept = has === kindOf(before[s])
      const own = has === EMPTY ? Math.min(c.by[EMPTY], c.shade) : c.by[has] // a shadow leaves it empty
      const others = [EMPTY, WHITE, BLACK].filter(k => k !== has).map(k => c.by[k])
      return c.seen >= 0.4 && (kept ? Math.min(c.same, own) : own) - Math.min(...others, kept ? 1 : c.same) > CLASH
    })
  }
  function arrive(fen, t) {
    if (model) remember()
    skipped.push(chess)
    chess = new Chess(fen)
    history.push({ gap: true, fen, t })
    since.clear(); old.clear(); calm.clear()
    root = null; asked = null; clean = null
    if (!model) return
    render(boardOf(chess), kind1, owner1)
    adopt(true)
  }
  const skipped = [] // the games before each gap
  function jump(fen) { arrive(fen, Math.max(0, lastEval)) }

  // Two half moves in a row without a pause between them
  function rankTwo(before, changes, base) {
    if ([...changes.values()].filter(x => x.gain > 0.25).length < 2) return null
    const cands = [], at = n => changes.has(index(n))
    for (const a of legal()) {
      if (same(a, blocked) || !at(a.from) && !at(a.to)) continue // from an unclear square: only as a rival
      chess.move(a)
      const mid = boardOf(chess)
      // A still board already contradicted the first one, so the order would be invented
      if (!denies(mid)) for (const b of legal()) {
        if (!at(b.from) && b.from !== a.to || !at(b.to) && b.to !== a.from) continue
        // The reply cannot have been on the board long before the move it answers
        const first = since.get(index(a.to)), second = since.get(index(b.to))
        if (first - second > 1000) continue
        chess.move(b); cands.push({ moves: [a, b], after: boardOf(chess), loose: !at(a.from) }); chess.undo()
      }
      chess.undo()
    }
    const two = cands.length ? rank(before, cands, changes, base) : null
    if (two) debug?.({ note: 'pair', best: two.best.moves.map(m => m.san), loose: two.best.loose, rivals: cands.filter(c => c !== two.best && c.cost - two.best.cost < 0.35).slice(0, 6).map(c => c.moves.map(m => m.san).join(' ') + ' ' + (c.cost - two.best.cost).toFixed(2) + ' ' + tells(before, two.best.after, c.after, 0.2)) })
    return two && !cands.some(c => c !== two.best && c.cost - two.best.cost < 0.35 && !tells(before, two.best.after, c.after, 0.2)) && !two.best.loose ? two : null
  }

  function push(rgba, t) {
    const events = []
    follow(rgba)
    let moving = 0
    for (let p = 0; p < n; p++) {
      const o = p * 3
      if (Math.abs(raw[o] - anchor[o]) + Math.abs(raw[o + 1] - anchor[o + 1]) + Math.abs(raw[o + 2] - anchor[o + 2]) > 0.42) {
        for (let i = 0; i < 3; i++) anchor[o + i] = cur[o + i] = raw[o + i]
        if (model) changed[p] = t
      } else for (let i = 0; i < 3; i++) cur[o + i] += (raw[o + i] - cur[o + i]) * 0.4 // average while still
    }
    // Count solid patches only: vibration and codec noise leave thin lines and dots
    const busy = p => t - changed[p] < SETTLE
    for (let p = gw; p < n - gw; p++) if (squareOf[p] >= 0 && busy(p) && busy(p - 1) && busy(p + 1) && busy(p - gw) && busy(p + gw)) moving++
    if (!model) { calibrate(); firstT = t }
    const now = moving / area < MAX_MOTION ? 'stable' : 'moving'
    if (now !== state) { state = now; stableSince = t; events.push({ type: 'state', state, t }) }
    if (pending) {
      if (state === 'stable' && t - stableSince >= DWELL_MOVE) { render(boardOf(chess), kind1, owner1); adopt(true); root = null }
      return events
    }
    if (t - lastEval < 200) return events
    lastEval = t
    measure(t)
    const doubt = mismatch(t) // before the position changes
    events.push(...evaluate(t, moving / area), ...doubt)
    return events
  }

  // The typed move was already on the last calm picture: that is the reference, the next one may show another move
  function adoptStill(before) {
    if (!still) return false
    const live = cur.slice(), after = boardOf(chess), learnt = [empty.slice(), unseen.slice(), seenEmpty.slice()]
    const looks = ([e, u, s]) => { empty.set(e); unseen.set(u); seenEmpty.set(s) }
    looks(clean ??= learnt)
    cur.set(still)
    measure(Infinity)
    render(after, kind1, owner1)
    // Colours only: the reference may already hold what is being typed. A piece that has arrived is proof enough:
    // the square it left may look much the same with or without it, so that one only has to be possible
    const shown = after.every((pc, s) => {
      const had = kindOf(before[s]), has = kindOf(pc)
      if (had === has) return true
      const c = squareCosts(s, (pc ?? before[s]).type)
      return c.seen > 0.3 && c.by[has] < c.by[had] + (has === EMPTY ? 0.4 : -0.1)
    })
    if (shown) adopt(true)
    else looks(learnt)
    cur.set(live)
    return shown
  }

  function play(san) {
    // The answer to a question keeps the games that go through it
    const g = asked?.find(x => x.move.san === san)
    if (g && g.parent === root && !pending) {
      commit(g, games.find(x => pathOf(x)[0] === g) ?? g, lastEval)
      return history.at(-1).san
    }
    const before = boardOf(chess), m = chess.move(san)
    since.clear(); old.clear(); calm.clear()
    if (model) {
      remember()
      // No calm board will come in a fast game: go on with what is in view
      if (fast) { measure(lastEval); settle(before, boardOf(chess), lastEval) } else pending = !adoptStill(before)
    }
    root = null
    blocked = null
    history.push({ san: m.san, from: m.from, to: m.to, t: lastEval > 0 ? lastEval : 0 })
    return m.san
  }

  function undo() {
    const after = boardOf(chess), gap = history.at(-1)?.gap
    if (!history.length) return null
    history.pop()
    const m = gap ? { san: null } : chess.undo()
    if (gap) { refused = places(chess.fen()); chess = skipped.pop() }
    since.clear(); old.clear(); calm.clear()
    if (!model) return m.san
    const prev = past.pop()
    render(boardOf(chess), kind0, owner0)
    seen = []; warned = new Set()
    pending = !prev
    root = null; plans.clear()
    if (prev) { ref.set(prev.ref); empty.set(prev.empty); unseen.set(prev.unseen); blurry.set(prev.blurry); if (!gap) blocked = { from: m.from, to: m.to, after } }
    return m.san
  }

  function pgn() {
    if (chess.isCheckmate()) chess.setHeader('Result', chess.turn() === 'w' ? '0-1' : '1-0')
    else chess.setHeader('Result', chess.isDraw() ? '1/2-1/2' : '*')
    return chess.pgn()
  }

  return { push, play, jump, undo, calmAt: () => lastCalm, lead: () => { heard = true }, fen: () => chess.fen(), pgn, history: () => history.map(h => ({ ...h })) }
}
