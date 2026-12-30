const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' // none that look like another

export const newRoom = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), n => LETTERS[n % 32]).join('')

// The room code that a person typed, or null if it cannot be one.
export function cleanRoom(text) {
  const code = String(text ?? '').replace(/[\s\p{Pd}]/gu, '').toUpperCase()
  return /^[A-HJ-NP-Z2-9]{6}$/.test(code) ? code : null
}

// { address } of the live relay, null if this server has none (a static host can answer with a page), undefined if there is no answer now.
export async function relayInfo({ fetch = globalThis.fetch } = {}) {
  try {
    const res = await fetch('/live/info', { cache: 'no-store', signal: AbortSignal.timeout(3000) })
    if (res.status >= 500) return undefined
    const { address } = await res.json().catch(() => null) ?? {}
    return res.ok && (address === null || typeof address === 'string') ? { address } : null
  } catch { return undefined }
}

const EVERY = 20_000 // ms, also the longest wait after a failure
const TOGETHER = 100 // ms, changes this close go in one request
const waitAfter = fails => Math.min(1000 * 2 ** (fails - 1), EVERY)

// Timers sleep in a hidden page and a locked phone loses its connections, so both are checked on the way back.
function onWake(run) {
  const visible = () => { if (document.visibilityState === 'visible') run() }
  globalThis.document?.addEventListener('visibilitychange', visible)
  globalThis.addEventListener?.('online', run)
  return () => {
    globalThis.document?.removeEventListener('visibilitychange', visible)
    globalThis.removeEventListener?.('online', run)
  }
}

// All that leaves this device.
const publicPart = ({ game, white, black, result, date, moves, status }) => ({
  game: (game ?? '').slice(0, 80), white: (white ?? '').slice(0, 80), black: (black ?? '').slice(0, 80), result, date, status: status ?? '',
  moves: moves.map(({ gap, fen, san }) => gap ? { gap: true, fen } : { san }),
})

// Takes a board out of its room. Without a connection the relay forgets it anyway, later.
export const takeOut = ({ room, id, key }, fetch = globalThis.fetch) =>
  fetch(`/live/${room}/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${key}` }, keepalive: true }).catch(() => {})

// Keeps a board up to date in a room. onState: 'live', 'offline' (it keeps trying) or 'refused' (full, not its key, or a wrong board).
export function publish({ room, id, key, onState = () => {}, fetch = globalThis.fetch }) {
  const url = `/live/${room}/${id}`, headers = { Authorization: `Bearer ${key}` }
  let body = null, sent = null, state = null
  let busy = false, stopped = false, left = false, fails = 0, timer

  function tell(next) {
    if (next !== state) onState(state = next)
  }

  function sendIn(ms) {
    clearTimeout(timer)
    timer = setTimeout(send, ms)
  }

  async function send() {
    clearTimeout(timer)
    if (busy || stopped || body === null) return
    busy = true
    sent = body
    const status = await fetch(url, {
      method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body, signal: AbortSignal.timeout(10_000),
    }).then(res => res.status, () => 0)
    busy = false
    if (left) return
    if (stopped) return remove() // it could arrive after the DELETE of stop()
    if (status === 403) {
      stopped = true
      unwake()
      return tell('refused')
    }
    const wrong = status === 400 || status === 413 // the same board would be refused again: wait for another
    fails = status === 204 || wrong ? 0 : fails + 1
    tell(status === 204 ? 'live' : wrong || status === 503 ? 'refused' : 'offline')
    if (fails) sendIn(waitAfter(fails))
    else if (body !== sent) sendIn(TOGETHER)
    else if (!wrong) sendIn(EVERY)
  }

  const remove = () => takeOut({ room, id, key }, fetch)

  const unwake = onWake(() => { fails = 0; send() })

  return {
    update(board) {
      body = JSON.stringify(publicPart(board))
      if (!stopped && !busy && !fails && body !== sent) sendIn(TOGETHER)
    },
    stop() {
      if (stopped) return
      stopped = true
      clearTimeout(timer)
      unwake()
      remove() // also if it was sent before this page was loaded
    },
    // Stops too, but the room keeps the board as it is.
    leave() {
      if (stopped) return
      stopped = left = true
      clearTimeout(timer)
      unwake()
    },
  }
}

// Follows all the boards of a room, in the order they came. onState: 'live' or 'offline' (it keeps trying). Returns a function that stops it.
export function watch({ room, onBoards, onState = () => {}, EventSource = globalThis.EventSource }) {
  const seats = new Set() // every id seen: a board that comes back keeps its place
  let boards = new Map(), source, timer, fails = 0, state = null

  function tell(next) {
    if (next !== state) onState(state = next)
  }

  function change(edit) {
    return e => {
      edit(JSON.parse(e.data))
      for (const id of boards.keys()) seats.add(id)
      onBoards([...seats].filter(id => boards.has(id)).map(id => boards.get(id)))
    }
  }

  function open() {
    clearTimeout(timer)
    source?.close()
    const mine = source = new EventSource(`/live/${room}`)
    mine.addEventListener('open', () => { fails = 0; tell('live') })
    mine.addEventListener('boards', change(all => { boards = new Map(all.map(b => [b.id, b])) }))
    mine.addEventListener('board', change(b => boards.set(b.id, b)))
    mine.addEventListener('left', change(({ id }) => boards.delete(id)))
    mine.addEventListener('error', () => {
      tell('offline')
      if (mine.readyState !== 2) return // it connects again by itself
      clearTimeout(timer)
      timer = setTimeout(open, waitAfter(++fails))
    })
  }

  const unwake = onWake(() => { fails = 0; open() })
  open()
  return () => {
    clearTimeout(timer)
    unwake()
    source.close()
  }
}
