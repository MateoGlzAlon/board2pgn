// The board seen from above, as the model reads it. It has to match model/board.py, which made its lessons.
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
  const { project } = camera(corners, width, height)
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

function inverse([a, b, c, d, e, f, g, h, i]) {
  return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d]
}
