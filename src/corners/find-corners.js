// Finds a board in the initial position in a picture, without any marks: first the points where four squares meet,
// then the grid that goes through most of them, and then where on that grid the board is.
import { turnCorners, validCorners } from './corners.js'
import { alternation, contrastOf, grayscale, refineCorners } from './refine-corners.js'

const POINTS = 160 // the strongest crossings that are looked at
const SEEDS = 60 // how many of them may start a grid
const LEAST = 10 // crossings that make a grid
const RING = Array.from({ length: 16 }, (_, i) => [Math.cos(i * Math.PI / 8), Math.sin(i * Math.PI / 8)])

// Returns { corners, sure }, or null if no board is clearly seen. The corners are in the order a8, h8, h1, a1;
// `sure` is false if it could not tell on which side White is.
export function findCorners(rgba, width, height) {
  const image = grayscale(rgba, width, height)
  for (const radius of [5, 3.5]) {
    const places = grids(crossings(image, width, height, radius)).map(grid => window(image, grid)).filter(place => place?.score > 0.4)
    for (const { corners } of places.sort((a, b) => b.score - a.score)) {
      const fit = refineCorners(rgba, width, height, corners)
      if (fit.confident && !isDrawn(fit.corners, Math.min(width, height))) return { corners: turnCorners(fit.corners, (fit.flipped ?? 0) / 90), sure: fit.flipped !== null }
    }
  }
  return null
}

// Many videos show a digital board in a corner of the picture: small, and too square for a camera.
function isDrawn(corners, picture) {
  const xs = corners.map(p => p[0]).sort((a, b) => a - b), ys = corners.map(p => p[1]).sort((a, b) => a - b)
  const width = xs[2] - xs[1], height = ys[2] - ys[1]
  return width < picture / 2 && Math.max(xs[1] - xs[0], xs[3] - xs[2], ys[1] - ys[0], ys[3] - ys[2], Math.abs(width - height)) < width * 0.03
}

// Where light and dark squares meet at a point: around it the picture is light, dark, light and dark.
// It is the ChESS response of Bennett and Lasenby (2013).
function crossings(image, width, height, radius) {
  const strength = new Float32Array(width * height), ring = new Float32Array(16), edge = Math.ceil(radius) + 1
  for (let y = edge; y < height - edge; y++) for (let x = edge; x < width - edge; x++) {
    let sum = 0
    for (let i = 0; i < 16; i++) sum += ring[i] = image(x + 0.5 + RING[i][0] * radius, y + 0.5 + RING[i][1] * radius)
    let cross = 0, line = 0
    for (let i = 0; i < 4; i++) cross += Math.abs(ring[i] + ring[i + 8] - ring[i + 4] - ring[i + 12])
    for (let i = 0; i < 8; i++) line += Math.abs(ring[i] - ring[i + 8])
    const middle = (image(x + 0.5, y + 0.5) + image(x + 1.5, y + 0.5) + image(x - 0.5, y + 0.5) + image(x + 0.5, y + 1.5) + image(x + 0.5, y - 0.5)) / 5
    strength[y * width + x] = cross - line - Math.abs(sum - 16 * middle)
  }
  const found = [], near = 4
  for (let y = edge; y < height - edge; y++) for (let x = edge; x < width - edge; x++) {
    const s = strength[y * width + x]
    if (s < 20) continue
    let top = true
    for (let j = Math.max(0, y - near); top && j <= Math.min(height - 1, y + near); j++) for (let i = Math.max(0, x - near); i <= Math.min(width - 1, x + near); i++) {
      const other = strength[j * width + i]
      if (other > s || other === s && (j < y || j === y && i < x)) { top = false; break }
    }
    if (top) found.push({ x: x + 0.5, y: y + 0.5, s })
  }
  return found.sort((a, b) => b.s - a.s).slice(0, POINTS)
}

// Grids through many crossings, the best first: { at(u, v) -> x, y; cells: [[u, v]...] }.
function grids(points) {
  const out = [], used = new Set()
  for (const start of points.slice(0, SEEDS)) {
    if (used.has(start)) continue
    const near = points.filter(p => p !== start).map(p => ({ p, d: Math.hypot(p.x - start.x, p.y - start.y) })).sort((a, b) => a.d - b.d).slice(0, 8).map(n => n.p)
    let best = null
    for (let i = 0; i < near.length; i++) for (let j = 0; j < near.length; j++) {
      const a = near[i], b = near[j], ax = a.x - start.x, ay = a.y - start.y, bx = b.x - start.x, by = b.y - start.y
      const turn = ax * by - ay * bx
      if (turn < 0.3 * Math.hypot(ax, ay) * Math.hypot(bx, by)) continue
      const c = nearest(points, a.x + bx, a.y + by, 0.3 * Math.min(Math.hypot(ax, ay), Math.hypot(bx, by)))
      if (!c || c === a || c === b || c === start) continue
      const grid = grow(points, [[0, 0, start], [1, 0, a], [1, 1, c], [0, 1, b]])
      if (grid && !(best?.cells.length >= grid.cells.length)) best = grid
    }
    if (!best || best.cells.length < LEAST) continue
    for (const [, , p] of best.cells) used.add(p)
    out.push(best)
    if (out.length === 6) break
  }
  return out.sort((a, b) => b.cells.length - a.cells.length)
}

function nearest(points, x, y, reach) {
  let best = null
  for (const p of points) {
    const d = Math.hypot(p.x - x, p.y - y)
    if (d < reach) { reach = d; best = p }
  }
  return best
}

// Adds the crossings next to the ones it has while they are where the grid expects them.
function grow(points, cells) {
  let at = plane(cells)
  for (let round = 0; round < 8 && at; round++) {
    const have = new Set(cells.map(([u, v]) => u + ' ' + v)), taken = new Set(cells.map(c => c[2])), more = []
    for (const [u, v] of cells) for (const [du, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const key = u + du + ' ' + (v + dv)
      if (have.has(key)) continue
      have.add(key)
      const [x, y] = at(u + du, v + dv), [x0, y0] = at(u, v), p = nearest(points, x, y, 0.22 * Math.hypot(x - x0, y - y0))
      if (p && !taken.has(p)) { taken.add(p); more.push([u + du, v + dv, p]) }
    }
    if (!more.length) break
    cells = [...cells, ...more]
    const us = cells.map(c => c[0]), vs = cells.map(c => c[1])
    if (Math.max(...us) - Math.min(...us) > 9 || Math.max(...vs) - Math.min(...vs) > 9) return null // a floor or a table cloth
    at = plane(cells)
  }
  return at && { at, cells }
}

// The perspective that takes (u, v) to the points, by least squares, or null.
function plane(cells) {
  const mx = cells.reduce((s, c) => s + c[2].x, 0) / cells.length, my = cells.reduce((s, c) => s + c[2].y, 0) / cells.length, scale = 100
  const A = Array.from({ length: 8 }, (_, i) => Array.from({ length: 9 }, (_, j) => i === j ? 1e-9 : 0))
  for (const [u, v, p] of cells) {
    const x = (p.x - mx) / scale, y = (p.y - my) / scale
    for (const [row, value] of [[[u, v, 1, 0, 0, 0, -u * x, -v * x], x], [[0, 0, 0, u, v, 1, -u * y, -v * y], y]]) {
      for (let i = 0; i < 8; i++) { for (let j = 0; j < 8; j++) A[i][j] += row[i] * row[j]; A[i][8] += row[i] * value }
    }
  }
  for (let i = 0; i < 8; i++) {
    const pivot = A.slice(i).reduce((best, r, k) => Math.abs(r[i]) > Math.abs(A[best][i]) ? i + k : best, i);
    [A[i], A[pivot]] = [A[pivot], A[i]]
    if (Math.abs(A[i][i]) < 1e-12) return null
    for (let r = 0; r < 8; r++) if (r !== i) { const f = A[r][i] / A[i][i]; for (let c = i; c <= 8; c++) A[r][c] -= f * A[i][c] }
  }
  const h = A.map((row, i) => row[8] / row[i])
  return (u, v) => { const w = h[6] * u + h[7] * v + 1; return [(h[0] * u + h[1] * v + h[2]) / w * scale + mx, (h[3] * u + h[4] * v + h[5]) / w * scale + my] }
}

// The 8 x 8 squares of the grid whose four middle rows alternate best.
function window(image, { at, cells }) {
  const us = cells.map(c => c[0]), vs = cells.map(c => c[1]), range = list => [Math.max(...list) - 8, Math.min(...list)]
  const [u0, u1] = range(us), [v0, v1] = range(vs)
  let best = null
  for (let u = u0 - 1; u <= u1 + 1; u++) for (let v = v0 - 1; v <= v1 + 1; v++) {
    const square = [[u, v], [u + 8, v], [u + 8, v + 8], [u, v + 8]].map(([a, b]) => at(a, b))
    if (!validCorners(square)) continue
    for (const turns of [0, 1]) {
      const corners = square.map((_, i) => square[(i + turns) % 4]), contrast = contrastOf(image, corners)
      if (contrast < 12) continue
      const score = alternation(image, corners, contrast)
      if (!(best?.score >= score)) best = { corners, score }
    }
  }
  return best
}
