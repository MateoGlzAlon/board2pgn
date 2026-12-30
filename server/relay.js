import { createHash, timingSafeEqual } from 'node:crypto'

// Passes the boards of a room on to everybody who watches it. Only in memory: after a restart the next PUT of each board brings it back.
const LIMITS = {
  body: 64 * 1024, // bytes of a board
  total: 32 * 1024 * 1024, // characters of all the boards
  behind: 2 * 1024 * 1024, // bytes that wait for a slow viewer: more than a full room, 24 boards of 64 KB
  boards: 24, // in a room
  rooms: 200,
  viewers: 60, // of a room
  moves: 1000,
  name: 80,
  silent: 50_000, // ms until a board is offline
  gone: 2 * 60 * 60_000, // ms until it is removed
  beat: 15_000,
}
const ROOM = /^[A-HJ-NP-Z2-9]{6}$/, ID = /^[a-z0-9]{8,32}$/, KEY = /^Bearer ([a-z0-9]{16,64})$/
const RESULTS = ['*', '1-0', '0-1', '1/2-1/2']

const isText = (x, max) => typeof x === 'string' && x.length <= max
const isTime = t => Number.isFinite(t) && t >= 0
const digest = key => createHash('sha256').update(key).digest() // always as long, as timingSafeEqual needs
const eventOf = (name, data) => `event: ${name}\ndata: ${data}\n\n`

// The known fields of a board, or null if one has a wrong shape. The viewers check the rules of chess.
function readBoard(text, limit) {
  try {
    const { version, game = '', white, black, result, date, moves, status } = JSON.parse(text)
    const ok = Number.isSafeInteger(version) && isText(game, limit.name) && isText(white, limit.name) && isText(black, limit.name) && RESULTS.includes(result) &&
      isText(date, 10) && isText(status, 20) && Array.isArray(moves) && moves.length <= limit.moves &&
      moves.every(m => isTime(m.t) && (m.gap === true ? isText(m.fen, 100) : m.gap === undefined && isText(m.san, 10)))
    return ok ? { version, game, white, black, result, date, status, moves: moves.map(({ gap, fen, san, t }) => gap ? { gap, fen, t } : { san, t }) } : null
  } catch { return null }
}

// A node handler (req, res, next) for the addresses under /live/. `address`: what phones on the same network can open, or a function that tells it.
export function createRelay({ address = null, now = Date.now, ...limits } = {}) {
  const limit = { ...LIMITS, ...limits }
  const rooms = new Map() // code -> { boards: id -> { key, seen, online, text }, viewers }
  let total = 0

  const textOf = board => `${board.text.slice(0, -1)},"online":${board.online}}` // text is the JSON of an object

  function answer(res, status) {
    res.writeHead(status, { 'Cache-Control': 'no-store' })
    res.end()
  }

  function send(room, viewer, text) {
    viewer.write(text)
    if (viewer.writableLength <= limit.behind) return
    room.viewers.delete(viewer) // its EventSource connects again and gets everything
    viewer.destroy()
  }

  const tell = (room, name, data) => { for (const viewer of room.viewers) send(room, viewer, eventOf(name, data)) }

  // The room of a code, new if nobody uses it yet, or null if there are too many.
  function enter(code) {
    if (!rooms.has(code)) {
      if (rooms.size >= limit.rooms) return null
      rooms.set(code, { boards: new Map(), viewers: new Set() })
    }
    return rooms.get(code)
  }

  function leaveIfEmpty(code) {
    const room = rooms.get(code)
    if (room && !room.boards.size && !room.viewers.size) rooms.delete(code)
  }

  function remove(code, id) {
    const room = rooms.get(code)
    total -= room.boards.get(id).text.length
    room.boards.delete(id)
    tell(room, 'left', JSON.stringify({ id }))
    leaveIfEmpty(code)
  }

  function store(code, id, key, body) {
    const old = rooms.get(code)?.boards.get(id)
    if (old && !timingSafeEqual(old.key, key)) return 403
    const read = readBoard(body, limit)
    if (!read) return 400
    const text = JSON.stringify({ id, ...read })
    const grown = total + text.length - (old?.text.length ?? 0)
    if (grown > limit.total || (!old && rooms.get(code)?.boards.size >= limit.boards)) return 503
    const room = enter(code)
    if (!room) return 503
    total = grown
    const board = { key, seen: now(), online: true, text }
    room.boards.set(id, board) // an old one keeps its place
    if (!old?.online || old.text !== text) tell(room, 'board', textOf(board))
    return 204
  }

  function put(req, res, code, id, key) {
    const chunks = []
    let size = 0
    req.on('data', chunk => {
      size += chunk.length
      if (size <= limit.body) return chunks.push(chunk)
      if (res.headersSent) return
      answer(res, 413)
      setTimeout(() => req.destroy(), 1000).unref() // whoever still sends is cut off: at once, the answer could get lost
    })
    req.on('end', () => { if (!res.headersSent) answer(res, store(code, id, key, Buffer.concat(chunks).toString())) })
  }

  function watch(res, code) {
    const room = enter(code)
    if (!room || room.viewers.size >= limit.viewers) return answer(res, 503)
    room.viewers.add(res)
    res.on('close', () => {
      room.viewers.delete(res)
      if (rooms.get(code) === room) leaveIfEmpty(code)
    })
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' })
    send(room, res, eventOf('boards', `[${[...room.boards.values()].map(textOf)}]`))
  }

  function handle(req, res, next) {
    const path = req.url.split('?')[0]
    if (!path.startsWith('/live/')) return next ? next() : answer(res, 404)
    res.on('error', () => {}) // a viewer that goes away in the middle of a write
    const [code, id, ...rest] = path.slice(6).split('/')
    if (code === 'info' && id === undefined) {
      if (req.method !== 'GET') return answer(res, 405)
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      return res.end(JSON.stringify({ address: typeof address === 'function' ? address() : address }))
    }
    if (!ROOM.test(code) || rest.length || (id !== undefined && !ID.test(id))) return answer(res, 400)
    if (id === undefined) return req.method === 'GET' ? watch(res, code) : answer(res, 405)
    if (req.method !== 'PUT' && req.method !== 'DELETE') return answer(res, 405)
    const bearer = KEY.exec(req.headers.authorization)?.[1]
    if (!bearer) return answer(res, 403)
    const key = digest(bearer)
    if (req.method === 'PUT') return put(req, res, code, id, key)
    const board = rooms.get(code)?.boards.get(id)
    if (board && !timingSafeEqual(board.key, key)) return answer(res, 403)
    if (board) remove(code, id)
    answer(res, 204)
  }

  // Looks for the boards that went silent.
  handle.sweep = () => {
    for (const [code, room] of rooms) {
      for (const [id, board] of room.boards) {
        const silence = now() - board.seen
        if (silence >= limit.gone) remove(code, id)
        else if (board.online && silence >= limit.silent) {
          board.online = false
          tell(room, 'board', textOf(board))
        }
      }
    }
  }

  const timers = [
    setInterval(handle.sweep, 5000),
    setInterval(() => { for (const room of rooms.values()) for (const viewer of room.viewers) send(room, viewer, ':\n\n') }, limit.beat),
  ]
  for (const timer of timers) timer.unref()

  handle.close = () => {
    timers.forEach(clearInterval)
    for (const room of rooms.values()) for (const viewer of room.viewers) viewer.end()
  }
  return handle
}
