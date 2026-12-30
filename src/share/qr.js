// A small QR encoder: bytes only, versions 1 to 25, level M, and level L for a text that does not fit in M.

// For each version from 1: error correction bytes per block, and number of blocks.
const M = [[10, 1], [16, 1], [26, 1], [18, 2], [24, 2], [16, 4], [18, 4], [22, 4], [22, 5], [26, 5], [30, 5], [22, 8], [22, 9],
  [24, 9], [24, 10], [28, 10], [28, 11], [26, 13], [26, 14], [26, 16], [26, 17], [28, 17], [28, 18], [28, 20], [28, 21]]
// What M cannot hold does not fit in L below version 22 either.
const L = [[28, 9], [30, 9], [30, 10], [26, 12]]
const SIZES = [...M.map(([ecc, blocks], i) => ({ version: i + 1, level: 0, ecc, blocks })),
  ...L.map(([ecc, blocks], i) => ({ version: i + 22, level: 1, ecc, blocks }))]

const MASKS = [
  (x, y) => (x + y) % 2 === 0,
  (x, y) => y % 2 === 0,
  x => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => ((x / 3 | 0) + (y >> 1)) % 2 === 0,
  (x, y) => x * y % 2 + x * y % 3 === 0,
  (x, y) => (x * y % 2 + x * y % 3) % 2 === 0,
  (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0,
]

// The rows of the code, true is dark, without the white margin of 4 modules that it needs around it.
export function qr(text) {
  const bytes = new TextEncoder().encode(text)
  const size = SIZES.find(s => headerBits(s) + bytes.length * 8 <= dataBytes(s) * 8)
  if (!size) throw new RangeError(`The text is too long for a QR code: ${bytes.length} bytes`)
  const { grid, free } = frame(size.version)
  const bits = toBits(withCorrection(toCodewords(bytes, size), size))
  let best = null, lowest = Infinity
  MASKS.forEach((mask, i) => {
    const rows = grid.map(row => [...row])
    free.forEach(([x, y], n) => { rows[y][x] = Boolean(bits[n]) !== mask(x, y) })
    drawFormat(rows, size.level, i)
    const score = penalty(rows)
    if (score < lowest) { best = rows; lowest = score }
  })
  return best
}

const headerBits = ({ version }) => 4 + (version < 10 ? 8 : 16)
const dataBytes = ({ version, ecc, blocks }) => totalBytes(version) - ecc * blocks

// All the modules less the finders, timing lines, alignment patterns, format and version.
function totalBytes(version) {
  const n = version > 1 ? (version / 7 | 0) + 2 : 0
  const alignment = n && (25 * n - 10) * n - 55
  return (16 * version + 128) * version + 64 - alignment - (version >= 7 ? 36 : 0) >> 3
}

function toCodewords(bytes, size) {
  const length = dataBytes(size)
  const lengthBits = headerBits(size) - 4
  const bits = [0, 1, 0, 0, ...number(bytes.length, lengthBits), ...toBits(bytes)]
  const out = Array(Math.min(length, Math.ceil((bits.length + 4) / 8))).fill(0) // it ends with 4 zeros, if there is room
  bits.forEach((bit, i) => { out[i >> 3] |= bit << (7 - i % 8) })
  for (let pad = 0xec; out.length < length; pad ^= 0xec ^ 0x11) out.push(pad)
  return out
}

const number = (value, length) => Array.from({ length }, (_, i) => value >> (length - 1 - i) & 1)
const toBits = bytes => Array.from(bytes).flatMap(b => number(b, 8))

// Splits the data in blocks, the longer ones last, and mixes them byte by byte with their correction bytes.
function withCorrection(data, { version, ecc, blocks }) {
  const short = data.length / blocks | 0
  const shorts = blocks - data.length % blocks
  const divisor = generator(ecc)
  const parts = Array.from({ length: blocks }, (_, i) => {
    const start = i * short + Math.max(0, i - shorts)
    return data.slice(start, start + short + (i < shorts ? 0 : 1))
  })
  const mix = (lists, length) => Array.from({ length }, (_, i) => lists.flatMap(list => list[i] ?? [])).flat()
  return [...mix(parts, short + 1), ...mix(parts.map(part => remainder(part, divisor)), ecc)]
}

function times(a, b) {
  let out = 0
  for (let i = 7; i >= 0; i--) out = out << 1 ^ (out >> 7) * 0x11d ^ (b >> i & 1) * a
  return out
}

// The product of (x - 2^i), without its first coefficient, which is 1.
function generator(degree) {
  const out = [...Array(degree - 1).fill(0), 1]
  for (let i = 0, root = 1; i < degree; i++, root = times(root, 2)) {
    for (let j = 0; j < degree; j++) out[j] = times(out[j], root) ^ (out[j + 1] ?? 0)
  }
  return out
}

function remainder(data, divisor) {
  const out = divisor.map(() => 0)
  for (const byte of data) {
    const factor = byte ^ out.shift()
    out.push(0)
    divisor.forEach((d, i) => { out[i] ^= times(d, factor) })
  }
  return out
}

// The fixed parts, and the places left for the data in the order in which it goes.
function frame(version) {
  const size = version * 4 + 17
  const grid = Array.from({ length: size }, () => Array(size).fill(null))
  const square = (cx, cy, radius, light) => {
    for (let y = Math.max(0, cy - radius); y <= Math.min(size - 1, cy + radius); y++) {
      for (let x = Math.max(0, cx - radius); x <= Math.min(size - 1, cx + radius); x++) {
        grid[y][x] = !light.includes(Math.max(Math.abs(x - cx), Math.abs(y - cy)))
      }
    }
  }
  for (let i = 0; i < size; i++) grid[6][i] = grid[i][6] = i % 2 === 0
  for (const [x, y] of [[3, 3], [size - 4, 3], [3, size - 4]]) square(x, y, 4, [2, 4])
  const centers = alignment(version, size), last = centers.length - 1
  centers.forEach((y, i) => centers.forEach((x, j) => {
    const onFinder = !i && !j || !i && j === last || i === last && !j
    if (!onFinder) square(x, y, 2, [1])
  }))
  if (version >= 7) {
    number(version << 12 | check(version, 12, 0x1f25), 18).reverse().forEach((bit, i) => {
      const far = size - 11 + i % 3, near = i / 3 | 0
      grid[near][far] = grid[far][near] = bit === 1
    })
  }
  drawFormat(grid, 0, 0) // only keeps the place
  return { grid, free: freePlaces(grid) }
}

function alignment(version, size) {
  if (version === 1) return []
  const count = (version / 7 | 0) + 2
  const step = Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2
  return [6, ...Array.from({ length: count - 1 }, (_, i) => size - 7 - step * (count - 2 - i))]
}

// Two columns at a time from the right, up and down in turns. The timing column is skipped.
function freePlaces(grid) {
  const size = grid.length, free = []
  for (let right = size - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right--
    for (let i = 0; i < size; i++) {
      const y = up ? size - 1 - i : i
      for (const x of [right, right - 1]) if (grid[y][x] === null) free.push([x, y])
    }
  }
  return free
}

// The remainder of a BCH code.
function check(value, degree, divisor) {
  let out = value
  for (let i = 0; i < degree; i++) out = out << 1 ^ (out >> degree - 1 & 1) * divisor
  return out & (1 << degree) - 1
}

function drawFormat(rows, level, mask) {
  const size = rows.length, data = level << 3 | mask
  const bits = number((data << 10 | check(data, 10, 0x537)) ^ 0x5412, 15).reverse()
  bits.forEach((bit, i) => {
    const dark = bit === 1
    if (i < 8) rows[i < 6 ? i : i + 1][8] = rows[8][size - 1 - i] = dark
    else rows[8][i === 8 ? 7 : 14 - i] = rows[size - 15 + i][8] = dark
  })
  rows[size - 8][8] = true
}

// How hard the code is to read, with the four rules of the standard.
function penalty(rows) {
  const size = rows.length
  const lines = [...rows, ...rows.map((_, x) => rows.map(row => row[x]))].map(line => line.map(Number).join(''))
  let score = 0, dark = 0
  for (const line of lines) {
    for (const [run] of line.matchAll(/0{5,}|1{5,}/g)) score += run.length - 2
    score += 40 * [...`0000${line}0000`.matchAll(/(?=00001011101|10111010000)/g)].length // looks like a finder
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const it = rows[y][x]
      dark += it
      if (y && x && it === rows[y - 1][x] && it === rows[y][x - 1] && it === rows[y - 1][x - 1]) score += 3
    }
  }
  return score + 10 * Math.floor(Math.abs(dark / size ** 2 - 0.5) * 20)
}
