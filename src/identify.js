import { movesOf, name, rootGame } from './rules.js'

const MARGIN = 2 // plies searched after the first match
const NEAR = 4, UNCLEAR = 2 // farthest board, and most unclear squares, for a sure answer
const LETTERS = { w: 0, b: 1 }
const SIDE = { '': -1 }

const CODES = ['wp', 'wn', 'wb', 'wr', 'wq', 'wk', 'bp', 'bn', 'bb', 'br', 'bq', 'bk']
for (const c of CODES) SIDE[c] = LETTERS[c[0]]
let seed = 1
const random = () => (seed = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9 | 0, Math.imul(seed ^ (seed >>> 12), 0x297a2d39))
const HASH = Object.fromEntries(CODES.map(c => [c, Int32Array.from({ length: 128 }, random)]))

// FAR[piece][from * 64 + to]: fewest moves on an empty board. Pawns may capture sideways and become a queen
const STEPS = { n: [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]], k: [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] }
function distances(steps) {
  const all = new Uint8Array(4096).fill(99)
  for (let from = 0; from < 64; from++) {
    const queue = [from]
    all[from * 64 + from] = 0
    for (const s of queue) for (const [dx, dy] of steps) {
      const x = s % 8 + dx, y = (s >> 3) + dy, to = y * 8 + x
      if (x >= 0 && x < 8 && y >= 0 && y < 8 && all[from * 64 + to] === 99) { all[from * 64 + to] = all[from * 64 + s] + 1; queue.push(to) }
    }
  }
  return all
}
const between = test => Uint8Array.from({ length: 4096 }, (_, i) => { const a = i >> 6, b = i & 63, dx = Math.abs(a % 8 - b % 8), dy = Math.abs((a >> 3) - (b >> 3)); return a === b ? 0 : test(dx, dy) })
const straight = (x, y) => !x || !y, slanted = (x, y) => x === y
const queen = between((x, y) => straight(x, y) || slanted(x, y) ? 1 : 2)
const FAR = {
  n: distances(STEPS.n), k: distances(STEPS.k), q: queen,
  r: between((x, y) => straight(x, y) ? 1 : 2),
  b: between((x, y) => slanted(x, y) ? 1 : (x + y) % 2 ? 99 : 2),
}
for (const side of 'wb') {
  for (const type of 'nkqrb') FAR[side + type] = FAR[type]
  FAR[side + 'p'] = Uint8Array.from({ length: 4096 }, (_, i) => {
    const from = i >> 6, to = i & 63, row = s => side === 'w' ? 7 - (s >> 3) : s >> 3 // rows from its own side
    const moves = (rows, files) => rows < files || rows <= 0 ? 99 : rows - (row(from) === 1 && rows - files >= 2 ? 1 : 0)
    if (from === to) return 0
    let best = moves(row(to) - row(from), Math.abs(from % 8 - to % 8))
    for (let x = 0; x < 8; x++) best = Math.min(best, moves(7 - row(from), Math.abs(from % 8 - x)) + queen[((side === 'w' ? 0 : 56) + x) * 64 + to])
    return best
  })
}
// The king that can still castle may jump two squares
const castled = (home, stops) => Uint8Array.from({ length: 64 }, (_, to) => Math.min(FAR.k[home * 64 + to], ...stops.map(s => 1 + FAR.k[s * 64 + to])))
const CASTLE = [castled(60, [62, 58]), castled(4, [6, 2])]

const SLOTS = 1 << 19, SEEN = new Float64Array(SLOTS) // boards already searched; half full counts as out of time
const RIGHTS = Array.from({ length: 16 }, (_, i) => [...'KQkq'].filter((_, j) => i >> j & 1).join(''))
function codesOf(fen) {
  return [...fen.split(' ')[0].replaceAll('/', '')].flatMap(c => c > '0' && c < '9' ? Array(+c).fill('') : [(c < 'a' ? 'w' : 'b') + c.toLowerCase()])
}
function placement(code) {
  let out = ''
  for (let y = 0; y < 8; y++) {
    out += (y ? '/' : '') + Array.from({ length: 8 }, (_, x) => { const c = code[y * 8 + x]; return c ? c[0] === 'w' ? c[1].toUpperCase() : c[1] : '1' }).join('')
  }
  return out.replace(/1+/g, m => m.length)
}
// Only a pawn beside the one that just moved two squares makes this matter
function passant(g) {
  if (g.ep < 0) return -1
  const x = g.ep % 8, row = g.ep + (g.turn === 'w' ? 8 : -8), pawn = g.turn + 'p'
  return x > 0 && g.code[row - 1] === pawn || x < 7 && g.code[row + 1] === pawn ? g.ep : -1
}

// Only queens are tried, so a promotion leaves the piece in doubt
function promoted(g) {
  for (; g.parent; g = g.parent) if (g.parent.code[g.from][1] === 'p' && g.code[g.to][1] === 'q') return true
  return false
}

/** Boards reachable from `fen` whose colours match. colours[64], a8 first: '', 'w', 'b', or null when unclear.
 *  boards: every different one from the smallest number of plies up to 2 more, nearest first; plies: how far each is.
 *  sure: safe to jump to boards[0]. turnSure: when false, the side to move of boards[0] is only a guess.
 *  complete: false when `limit` (boards) or maxPlies cut the search, so a missing board proves nothing. */
export function identify(fen, colours, maxPlies = 14, limit = 40000) {
  const code = codesOf(fen), root = rootGame(fen, null, code)
  const found = new Map()
  SEEN.fill(0)
  let nodes = 0, stored = 0, late = false
  // For each side: squares to fill, squares to leave, pieces now, and the pieces it may end with
  const fill = [0, 0], leave = [0, 0], count = [0, 0], least = [0, 0], most = [0, 0]
  const wanted = Int8Array.from(colours, c => c === null ? -2 : c ? LETTERS[c] : -1) // -2 unclear, -1 empty
  colours.forEach((want, s) => {
    const now = code[s] && code[s][0]
    if (now) count[LETTERS[now]]++
    if (want === null) { most[0]++; most[1]++; return }
    if (want) { least[LETTERS[want]]++; most[LETTERS[want]]++ }
    if (now === want) return
    if (want) fill[LETTERS[want]]++
    if (now) leave[LETTERS[now]]++
  })
  const now = [...fill, ...leave, ...count] // state of the board being searched
  const next = new Array(6), men = new Uint8Array(64)
  const change = (state, code, squares, codes) => {
    for (let i = 0; i < 6; i++) next[i] = state[i]
    for (let i = 0; i < squares.length; i++) {
      const s = squares[i], want = wanted[s], a = SIDE[code[s]], b = SIDE[codes[i]]
      if (a >= 0) { next[4 + a]--; if (want === a) next[a]++; else if (want > -2) next[2 + a]-- }
      if (b >= 0) { next[4 + b]++; if (want === b) next[b]--; else if (want > -2) next[2 + b]++ }
    }
  }
  // Can `left` more plies, the first by side `first`, still reach the colours? Never says no wrongly
  const possible = (v, left, first, rights) => {
    for (let k = 0; k < 2; k++) {
      const own = k === first ? left + 1 >> 1 : left >> 1, other = left - own
      const castle = own && (k ? rights.includes('k') || rights.includes('q') : rights.includes('K') || rights.includes('Q')) ? 1 : 0
      const taken = Math.min(other, v[4 + k] - least[k]) // most pieces it can still lose
      if (taken < 0 || v[4 + k] - most[k] > other || v[k] > own + castle || v[2 + k] > own + castle + taken) return false
    }
    return true
  }
  // The same question with the moves that some piece needs to get to each square to fill. A piece that already
  // stands on a square of its colour costs one more: another has to come to that square
  const near = (g, v, left) => {
    const { code, rights, turn } = g
    for (let k = 0; k < 2; k++) {
      if (!v[k]) continue
      const own = k === LETTERS[turn] ? left + 1 >> 1 : left >> 1
      const castle = own && (k ? rights.includes('k') || rights.includes('q') : rights.includes('K') || rights.includes('Q')) ? 1 : 0
      let spare = own + castle - v[k], count = 0
      if (spare > 3 * v[k]) continue
      for (let s = 0; s < 64; s++) if (SIDE[code[s]] === k) men[count++] = s
      for (let t = 0; t < 64; t++) if (wanted[t] === k && SIDE[code[t]] !== k) {
        let best = 99
        for (let i = 0; i < count && best > 1; i++) {
          const s = men[i], c = code[s], d = (castle && c[1] === 'k' ? CASTLE[k][t] : FAR[c][s * 64 + t]) + (wanted[s] === k ? 1 : 0)
          if (d < best) best = d
        }
        if ((spare -= best - 1) < 0) return false
      }
    }
    return true
  }
  const search = (g, state, left, plies, h1, h2) => {
    if (++nodes > limit) late = true
    if (late || !near(g, state, left)) return
    if (!left) {
      if (state[0] || state[1] || state[2] || state[3]) return
      const key = g.code.join(), old = found.get(key)
      if (!old) found.set(key, { g, plies, turnSure: true })
      else if (g.turn !== old.g.turn && plies === old.plies + 1) old.turnSure = false
      return
    }
    const side = LETTERS[g.turn], other = 1 - side
    const own = left + 1 >> 1, room = own - 1 - state[side] + (side ? g.rights.includes('k') || g.rights.includes('q') : g.rights.includes('K') || g.rights.includes('Q'))
    const fits = (squares, codes) => {
      // First the cheap part: the squares of its own colour that the move fills and leaves
      if (squares.length === 2) {
        const to = codes[0] ? 0 : 1
        if ((wanted[squares[1 - to]] === side ? 1 : 0) - (wanted[squares[to]] === side ? 1 : 0) > room) return false
      }
      change(state, g.code, squares, codes); return possible(next, left - 1, other, g.rights)
    }
    for (const x of movesOf(g, -1, fits)) {
      let a = h1, b = h2
      for (let i = 0; i < x.squares.length; i++) {
        const s = x.squares[i], from = HASH[g.code[s]], to = HASH[x.codes[i]]
        if (from) { a ^= from[s * 2]; b ^= from[s * 2 + 1] }
        if (to) { a ^= to[s * 2]; b ^= to[s * 2 + 1] }
      }
      const rest = left + 16 * (x.turn === 'w' ? 1 : 0) + 32 * RIGHTS.indexOf(x.rights) + 512 * (x.ep < 0 ? 0 : 1 + passant(x))
      // 53 bits: two different boards would need the same number by chance
      const key = (a >>> 0) * 2097152 + ((b ^ Math.imul(rest, 0x9e3779b1)) >>> 11)
      let at = key % SLOTS
      while (SEEN[at] && SEEN[at] !== key) at = at + 1 & SLOTS - 1
      if (SEEN[at]) continue
      SEEN[at] = key
      if (++stored > SLOTS / 2) late = true
      change(state, g.code, x.squares, x.codes)
      const v = next.slice()
      search(x, v, left - 1, plies, a, b)
      if (late) return
    }
  }
  let first = -1, done = -1
  for (let plies = 0; plies <= maxPlies && (first < 0 || plies <= first + MARGIN); plies++) {
    if (possible(now, plies, LETTERS[root.turn], root.rights)) search(root, now, plies, plies, 0, 0)
    if (late) break
    done = plies
    if (first < 0 && found.size) first = plies
  }
  const all = [...found.values()], best = all[0]
  return {
    boards: all.map(({ g, plies }) => {
      const ep = passant(g), move = +(fen.split(' ')[5] ?? 1) + (plies + (root.turn === 'b' ? 1 : 0) >> 1)
      return `${placement(g.code)} ${g.turn} ${g.rights || '-'} ${ep < 0 ? '-' : name(ep)} 0 ${move}`
    }),
    sure: first >= 0 && first <= NEAR && done > first && !(all[1]?.plies <= first + 1) && colours.filter(c => c === null).length <= UNCLEAR && !promoted(best.g),
    turnSure: best?.turnSure ?? false,
    complete: first >= 0 && done >= first + MARGIN,
    plies: all.map(x => x.plies), done, nodes,
  }
}
