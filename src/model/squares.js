// The board seen from above, as the model reads it. It has to match training/board.py, which made its lessons.
import { camera, homography } from './geometry.js'

const CELL = 24, MARGIN = 2, N = 8 + 2 * MARGIN // px per square; squares around the board, where tall pieces lean
export const SIZE = N * CELL

// Returns board(rgba) -> Float32Array 3 x SIZE x SIZE in 0..1, and `lean`: 2 x N x N, where the top of
// a stick one square tall is seen, in squares, from the centre of each square.
export function boardReader(corners, width, height) {
  const H = homography(corners)
  const at = (x, y) => {
    const w = H[6] * x + H[7] * y + 1
    return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]
  }
  const back = inverse(H)
  const project = camera(corners, width, height)
  const lean = new Float32Array(2 * N * N)
  for (let i = 0; i < N * N; i++) {
    const x = i % N - MARGIN + 0.5, y = Math.floor(i / N) - MARGIN + 0.5
    const [u, v] = project(x, y, 1)
    const w = back[6] * u + back[7] * v + back[8]
    const to = [(back[0] * u + back[1] * v + back[2]) / w - x, (back[3] * u + back[4] * v + back[5]) / w - y]
    to.forEach((d, k) => { lean[k * N * N + i] = Math.min(3, Math.max(-3, d)) })
  }
  const board = rgba => {
    const out = new Float32Array(3 * SIZE * SIZE)
    const px = (x, y, c) => x < 0 || y < 0 || x >= width || y >= height ? 0 : rgba[(y * width + x) * 4 + c]
    for (let j = 0; j < SIZE; j++) {
      for (let i = 0; i < SIZE; i++) {
        const [u, v] = at(i / CELL - MARGIN, j / CELL - MARGIN)
        const x = Math.floor(u), y = Math.floor(v), a = u - x, b = v - y
        for (let c = 0; c < 3; c++) {
          out[(c * SIZE + j) * SIZE + i] = ((px(x, y, c) * (1 - a) + px(x + 1, y, c) * a) * (1 - b) + (px(x, y + 1, c) * (1 - a) + px(x + 1, y + 1, c) * a) * b) / 255
        }
      }
    }
    return out
  }
  return { board, lean }
}

const median = list => {
  const v = Float64Array.from(list).sort(), m = v.length >> 1
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
}

// The corners in this picture, from those of the picture before: a board that slides or turns on the table.
// The same as follow() in training/board.py, step by step. It looks where the lines between light and dark squares are now;
// without enough lines that agree, or if no corner moved 0.05 squares, it returns the same `corners` it was given.
export function follow(rgba, width, height, corners) {
  const reach = 8, least = 0.05, most = 0.35
  // In corners pixel i covers i to i + 1; in the straightened board i is its middle
  const pic = boardReader(corners.map(p => p.map(v => v - 0.5)), width, height).board(rgba), plane = SIZE * SIZE
  const inner = [[], []] // the middle of the light and the dark squares
  for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
    const row = Math.floor(j / CELL) - MARGIN, col = Math.floor(i / CELL) - MARGIN
    if (row >= 0 && row < 8 && col >= 0 && col < 8 && Math.abs(j % CELL - CELL / 2) < 7 && Math.abs(i % CELL - CELL / 2) < 7) inner[(row + col) % 2].push(j * SIZE + i)
  }
  const [light, dark] = inner.map(at => [0, 1, 2].map(c => median(at.map(p => pic[c * plane + p]))))
  const apart = light.map((v, c) => v - dark[c]), size = apart.reduce((sum, v) => sum + v * v, 0)
  if (size < (20 / 255) ** 2) return corners
  const shade = p => apart.reduce((sum, v, c) => sum + (pic[c * plane + p] - dark[c]) * v, 0) / size // 1 on a light square, 0 on a dark one

  const found = [] // x, y of a line in squares from the centre, whether it tells of y, how far it is from its place
  for (const axis of [0, 1]) for (let line = 1; line < 8; line++) for (let n = 0; n < 8; n++) {
    const at = (line + MARGIN) * CELL, k = (n + MARGIN) * CELL, away = []
    for (let j = k + 3; j < k + CELL - 3; j++) {
      const strip = []
      for (let i = at - reach; i <= at + reach; i++) {
        const v = shade(axis ? i * SIZE + j : j * SIZE + i)
        strip.push((line + n) % 2 ? v : 1 - v) // light before the line
      }
      const one = (strip[0] + strip[1]) / 2, two = (strip.at(-1) + strip.at(-2)) / 2
      if (Math.abs(one - 1) >= 0.3 || Math.abs(two) >= 0.3) continue
      away.push(strip.reduce((sum, v) => sum + (v - two) / (one - two), 0) - reach - 0.5) // the line itself is in the middle of a pixel
    }
    if (away.length >= 6) found.push({ x: axis ? n - 3.5 : line - 4, y: axis ? line - 4 : n - 3.5, axis, away: median(away) / CELL })
  }
  if (found.length < 30) return corners

  // The slide and the turn that explain most lines
  const rows = found.map(f => f.axis ? [0, 1, f.x] : [1, 0, -f.y])
  let weight = found.map(() => 1), move, off
  for (let round = 0; round < 10; round++) {
    const sum = g => rows.reduce((total, r, i) => total + weight[i] * g(r, i), 0)
    const M = [0, 1, 2].flatMap(a => [0, 1, 2].map(b => sum(r => r[a] * r[b]) + (a === b ? 1e-6 : 0)))
    const right = [0, 1, 2].map(a => sum((r, i) => r[a] * found[i].away)), back = inverse(M)
    const det = M[0] * back[0] + M[1] * back[3] + M[2] * back[6]
    move = [0, 1, 2].map(a => (back[a * 3] * right[0] + back[a * 3 + 1] * right[1] + back[a * 3 + 2] * right[2]) / det)
    off = found.map((f, i) => Math.abs(f.away - rows[i][0] * move[0] - rows[i][1] * move[1] - rows[i][2] * move[2]))
    weight = off.map(o => 1 / (1 + (o / 0.02) ** 2) ** 2)
  }
  const good = found.filter((_, i) => off[i] < 0.05), down = good.filter(f => f.axis).length
  if (Math.min(down, good.length - down) < 10 || good.length < 30 || good.length < 0.7 * found.length || Math.max(...move.map(Math.abs)) > most) return corners
  const [dx, dy, turn] = move, c = Math.cos(turn), s = Math.sin(turn)
  const old = [[-4, -4], [4, -4], [4, 4], [-4, 4]], now = old.map(([x, y]) => [x * c - y * s + dx, x * s + y * c + dy])
  if (Math.max(...now.map(([x, y], i) => Math.hypot(x - old[i][0], y - old[i][1]))) < least) return corners
  const H = homography(corners)
  return now.map(([x, y]) => {
    const u = x + 4, v = y + 4, w = H[6] * u + H[7] * v + 1
    return [(H[0] * u + H[1] * v + H[2]) / w, (H[3] * u + H[4] * v + H[5]) / w]
  })
}

function inverse([a, b, c, d, e, f, g, h, i]) {
  return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d]
}
