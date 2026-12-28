import { Chess } from 'chess.js'
import { camera, homography, silhouette } from './geometry.js'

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

const FILES = 'abcdefgh'
const name = s => FILES[s % 8] + (8 - (s >> 3))
const index = n => FILES.indexOf(n[0]) + (8 - n[1]) * 8
const EMPTY = 0, EDGE = 1, WHITE = 2, BLACK = 3

export function createDetector({ width, height, corners, debug }) {
  const chess = new Chess()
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

  function sample(rgba) {
    const k = 4 / (step * step)
    for (let r = 0, p = 0; r < gh; r++) for (let c = 0; c < gw; c++, p++) {
      let R = 0, G = 0, B = 0
      for (let j = 0; j < step; j++) {
        let o = ((y0 + r * step + j) * width + x0 + c * step) * 4
        for (let i = 0; i < step; i++, o += 4) { R += rgba[o]; G += rgba[o + 1]; B += rgba[o + 2] }
      }
      raw[p * 3] = LOG[R * k | 0]; raw[p * 3 + 1] = LOG[G * k | 0]; raw[p * 3 + 2] = LOG[B * k | 0]
    }
  }

  const lum = (a, b, q) => a[q * 3] + a[q * 3 + 1] + a[q * 3 + 2] - b[q * 3] - b[q * 3 + 1] - b[q * 3 + 2]
  // Cost 0..1 between two images. A shadow lowers the brightness smoothly and costs little;
  // a piece with the same tone as its square is given away by its relief.
  let shift = 0 // brightness change of the last diff()
  function diff(a, b, p, g) {
    const x = p % gw, l = x ? p - 1 : p, r = x < gw - 1 ? p + 1 : p, u = p >= gw ? p - gw : p, w = p < n - gw ? p + gw : p
    const relief = ((lum(a, b, r) - lum(a, b, l)) ** 2 + (lum(a, b, w) - lum(a, b, u)) ** 2) / 9
    const o = p * 3
    const d0 = a[o] - g[0] - b[o], d1 = a[o + 1] - g[1] - b[o + 1], d2 = a[o + 2] - g[2] - b[o + 2]
    const m = shift = (d0 + d1 + d2) / 3
    // Practically identical: skip the expensive part
    if (Math.max(Math.abs(d0), Math.abs(d1), Math.abs(d2)) < 0.03 && relief < 0.004) return 0
    // Colour: what remains after darkening or lightening b by a factor
    const a0 = Math.exp(a[o] - g[0]) - 24, a1 = Math.exp(a[o + 1] - g[1]) - 24, a2 = Math.exp(a[o + 2] - g[2]) - 24
    const b0 = Math.exp(b[o]) - 24, b1 = Math.exp(b[o + 1]) - 24, b2 = Math.exp(b[o + 2]) - 24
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
      gain[ch] = v.length ? v.sort((a, b) => a - b)[v.length >> 1] : 0
    }
  }

  // Learns from the reference the colour of the empty squares and of each side
  function calibrate() {
    render(boardOf(chess), kind0, owner0)
    ref.set(cur)
    for (const parity of [0, 1]) {
      const idx = []
      for (let p = 0; p < n; p++) {
        const s = squareOf[p]
        if (s >= 0 && (s % 8 + (s >> 3)) % 2 === parity && inner[p] && kind0[p] === EMPTY) idx.push(p)
      }
      const fit = [0, 1, 2].map(ch => plane(idx, ch))
      for (let p = 0; p < n; p++) {
        const s = squareOf[p]
        if (s < 0 || (s % 8 + (s >> 3)) % 2 !== parity) continue
        for (let ch = 0; ch < 3; ch++) empty[p * 3 + ch] = fit[ch][0] + fit[ch][1] * grid[p * 2] + fit[ch][2] * grid[p * 2 + 1]
      }
    }
    for (let p = 0; p < n; p++) if (squareOf[p] < 0) for (let ch = 0; ch < 3; ch++) empty[p * 3 + ch] = ref[p * 3 + ch]
    for (let p = 0; p < n; p++) unseen[p] = squareOf[p] < 0 && kind0[p] !== EMPTY ? 1 : 0
    learnEmpty()
    model = [WHITE, BLACK].map(k => {
      const m = [0, 0, 0], v = [0, 0, 0]
      let c = 0
      for (let p = 0; p < n; p++) if (kind0[p] === k) { feat(ref, p, m, [0, 0, 0], 1); c++ }
      for (let i = 0; i < 3; i++) m[i] /= c || 1
      for (let p = 0; p < n; p++) if (kind0[p] === k) { const f = [0, 0, 0]; feat(ref, p, f, [0, 0, 0], 1); for (let i = 0; i < 3; i++) v[i] += (f[i] - m[i]) ** 2 }
      return { m, v: v.map((x, i) => x / (c || 1) + (i ? 0.004 : 0.03)) }
    })
    debug?.({ model, eye, step, gw, gh, area })
  }
  // brightness and two colour axes
  function feat(src, p, out, g) {
    const o = p * 3, r = src[o] - g[0], q = src[o + 1] - g[1], b = src[o + 2] - g[2]
    out[0] += (r + q + b) / 3; out[1] += r - q; out[2] += q - b
  }
  function plane(idx, ch) {
    let w = [0, 0, 0], tol = Infinity
    const med = idx.map(p => ref[p * 3 + ch]).sort((a, b) => a - b)[idx.length >> 1] ?? 0
    w = [med, 0, 0]; tol = 0.4
    for (let it = 0; it < 4; it++, tol = Math.max(0.15, tol * 0.6)) {
      const M = [[1e-6, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]]
      for (const p of idx) {
        const x = [1, grid[p * 2] - 4, grid[p * 2 + 1] - 4], y = ref[p * 3 + ch]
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
    for (let p = 0; p < n; p++) {
      if (kind0[p] !== EMPTY) continue
      const o = p * 3
      if (unseen[p] || ref[o] + ref[o + 1] + ref[o + 2] > empty[o] + empty[o + 1] + empty[o + 2] - 0.6) { unseen[p] = 0; for (let i = 0; i < 3; i++) empty[o + i] = ref[o + i] }
    }
  }

  // A knocked camera shifts everything by a few pixels: find the small affine motion that
  // best maps the reference onto the current image, ignoring samples that differ a lot.
  const bright = (a, p) => (a[p * 3] + a[p * 3 + 1] + a[p * 3 + 2]) / 3
  let alignedAt = -Infinity
  function realign() {
    const g0 = (gain[0] + gain[1] + gain[2]) / 3
    const total = [0, 0, 0, 0, 0, 0]
    const at = (q, k) => { const x = (q % gw) / gw - 0.5, y = (q / gw | 0) / gh - 0.5; return total[k] + total[k + 1] * x + total[k + 2] * y }
    let first = 0, last = 0
    for (let it = 0; it < 4; it++) {
      const M = Array.from({ length: 6 }, () => new Float64Array(7))
      let err = 0, count = 0
      for (let p = gw + 1; p < n - gw - 1; p += 2) {
        if (squareOf[p] < 0 || !visible[p]) continue
        const v = warped(ref, p, at(p, 0), at(p, 3))
        if (v === null) continue
        const e = bright(cur, p) - g0 - v
        err += Math.min(Math.abs(e), 0.5); count++
        if (Math.abs(e) > 0.5) continue
        const gx = (bright(cur, p + 1) - bright(cur, p - 1)) / 2, gy = (bright(cur, p + gw) - bright(cur, p - gw)) / 2
        if (Math.abs(gx) + Math.abs(gy) < 0.05) continue
        const x = (p % gw) / gw - 0.5, y = (p / gw | 0) / gh - 0.5
        const j = [gx, gx * x, gx * y, gy, gy * x, gy * y]
        for (let a = 0; a < 6; a++) { for (let b = 0; b < 6; b++) M[a][b] += j[a] * j[b]; M[a][6] += j[a] * e }
      }
      if (count < area * 16) return false
      if (!it) first = err / count
      last = err / count
      if (it === 3) break
      for (let i = 0; i < 6; i++) {
        M[i][i] += 0.5
        for (let q = 0; q < 6; q++) if (q !== i) { const f = M[q][i] / M[i][i]; for (let c = i; c < 7; c++) M[q][c] -= f * M[i][c] }
      }
      for (let i = 0; i < 6; i++) total[i] += M[i][6] / M[i][i]
    }
    const size = Math.max(Math.hypot(total[0], total[3]), Math.hypot(total[1], total[4]) / 2, Math.hypot(total[2], total[5]) / 2)
    if (size < 0.15 || size > 4 || last > first * 0.8) return false
    for (const a of [ref, empty]) {
      const old = a.slice()
      for (let p = 0; p < n; p++) for (let i = 0; i < 3; i++) a[p * 3 + i] = bilinear(old, p, at(p, 0), at(p, 3), i) ?? old[p * 3 + i]
    }
    return true
  }
  function bilinear(a, p, dx, dy, i) {
    const x = p % gw + dx, y = (p / gw | 0) + dy, xi = Math.floor(x), yi = Math.floor(y)
    if (xi < 0 || yi < 0 || xi >= gw - 1 || yi >= gh - 1) return null
    const fx = x - xi, fy = y - yi, o = (yi * gw + xi) * 3 + i
    return (a[o] * (1 - fx) + a[o + 3] * fx) * (1 - fy) + (a[o + gw * 3] * (1 - fx) + a[o + gw * 3 + 3] * fx) * fy
  }
  function warped(a, p, dx, dy) {
    const r = bilinear(a, p, dx, dy, 0)
    return r === null ? null : (r + bilinear(a, p, dx, dy, 1) + bilinear(a, p, dx, dy, 2)) / 3
  }

  function measure(t) {
    for (let p = 0; p < n; p++) visible[p] = t - changed[p] >= SETTLE ? 1 : 0
    measureGain()
    if (t - alignedAt >= 900 && (alignedAt = t, realign())) debug?.({ note: 'realigned', t })
    const f = [0, 0, 0]
    for (let p = 0; p < n; p++) {
      if (!visible[p] || !reach[p]) { cSame[p] = cEmpty[p] = cWhite[p] = cBlack[p] = cShade[p] = 0; continue }
      cSame[p] = toCost(diff(cur, ref, p, gain), shift, 0.6)
      const d = diff(cur, empty, p, gain)
      cEmpty[p] = toCost(d, shift, 0.6)
      cShade[p] = toCost(d, shift, 6) // empty but in deep shadow
      if (kind0[p] === EMPTY && squareOf[p] >= 0) cSame[p] = Math.min(cSame[p], cEmpty[p]) // the reference may have been taken in shadow
      f[0] = f[1] = f[2] = 0
      feat(cur, p, f, gain)
      for (const k of [0, 1]) {
        const { m, v } = model[k]
        const d = (f[0] - m[0]) ** 2 / v[0] + (f[1] - m[1]) ** 2 / v[1] + (f[2] - m[2]) ** 2 / v[2]
        ;(k ? cBlack : cWhite)[p] = 1 - Math.exp(-d / 6)
      }
      if (blurry[p]) cSame[p] = Math.min(cSame[p], kind0[p] === WHITE ? cWhite[p] : kind0[p] === BLACK ? cBlack[p] : squareOf[p] >= 0 && kind0[p] === EMPTY ? cEmpty[p] : 0)
    }
  }

  // Cost of explaining the image with these pieces, in squares
  function costAt(p, pieces) {
    const k = kind1[p]
    if (squareOf[p] < 0 && k === EMPTY && kind0[p] === EMPTY) return 0
    if (k === kind0[p] && owner1[p] === owner0[p]) return k === EDGE ? cSame[p] / 2 : cSame[p]
    if (k === EMPTY) return unseen[p] ? cSame[p] / (kind0[p] === EDGE ? 2 : 1) : cEmpty[p] // unseen: neither for nor against
    if (k === WHITE) return cWhite[p]
    if (k === BLACK) return cBlack[p]
    return Math.min(cEmpty[p], pieces[owner1[p]].color === 'w' ? cWhite[p] : cBlack[p]) / 2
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

  // Squares whose content seems to have changed: Map square -> {to: what it looks like, gain}
  function readChanges(pieces, min) {
    owner1.fill(-1)
    const out = new Map()
    for (let s = 0; s < 64; s++) {
      const old = kindOf(pieces[s]), c = squareCosts(s, pieces[s]?.type ?? 'p')
      if (c.seen < 0.4) continue
      const to = [EMPTY, WHITE, BLACK].filter(k => k !== old).sort((a, b) => c.by[a] - c.by[b])[0]
      if (c.same - c.by[to] > min && !(to === EMPTY && pushed(s, pieces[s]))) out.set(s, { to, gain: c.same - c.by[to], shade: c.shade })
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
      if (clash.some(([s, x]) => x.gain > 0.35 && !stale(s, x) && kindOf(c.after[s]) !== x.to && (v.gains.get(s) ?? 0) < Math.min(0.35, x.gain - 0.25)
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

  function evaluate(t, moving) {
    measure(t)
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
    sample(rgba)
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
      if (state === 'stable' && t - stableSince >= DWELL_MOVE) adopt(true)
      return events
    }
    if (t - lastEval < 200) return events
    lastEval = t
    events.push(...evaluate(t, moving / area))
    return events
  }

  function play(san) {
    const m = chess.move(san)
    since.clear(); old.clear(); calm.clear()
    if (model) { remember(); pending = true }
    blocked = null
    history.push({ san: m.san, from: m.from, to: m.to, t: lastEval > 0 ? lastEval : 0 })
    return m.san
  }

  function undo() {
    const after = boardOf(chess), m = chess.undo()
    if (!m) return null
    history.pop()
    since.clear(); old.clear(); calm.clear()
    if (!model) return m.san
    const prev = past.pop()
    render(boardOf(chess), kind0, owner0)
    seen = []; warned = new Set()
    pending = !prev
    if (prev) { ref.set(prev.ref); empty.set(prev.empty); unseen.set(prev.unseen); blurry.set(prev.blurry); blocked = { from: m.from, to: m.to, after } }
    return m.san
  }

  function pgn() {
    if (chess.isCheckmate()) chess.setHeader('Result', chess.turn() === 'w' ? '0-1' : '1-0')
    else chess.setHeader('Result', chess.isDraw() ? '1/2-1/2' : '*')
    return chess.pgn()
  }

  return { push, play, undo, fen: () => chess.fen(), pgn, history: () => history.map(h => ({ ...h })) }
}
