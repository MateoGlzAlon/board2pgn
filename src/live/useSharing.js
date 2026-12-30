import { useEffect, useRef, useState } from 'react'
import { cleanRoom, newRoom, publish, relayInfo } from './live.js'

const KEY = 'board2pgn-room' // only for this tab: another one is another board
const code = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => 'abcdefghijklmnopqrstuvwxyz234567'[x & 31]).join('')

function saved() {
  try { return JSON.parse(sessionStorage.getItem(KEY)) } catch { return null }
}

function save(share) {
  try { share ? sessionStorage.setItem(KEY, JSON.stringify(share)) : sessionStorage.removeItem(KEY) } catch { /* it lasts until the page is closed */ }
}

const share = room => {
  const value = { room, id: code(12), key: code(32) }
  save(value)
  return value
}

// The address #join=ABC234 puts this board in that room.
function fromAddress() {
  const room = cleanRoom(location.hash.match(/^#join=(.+)/)?.[1] ?? '')
  if (!room) return saved()
  history.replaceState(null, '', location.pathname + location.search)
  const old = saved()
  return old?.room === room ? old : share(room)
}

// Shows `board` live in a room: { white, black, result, date, moves, status }, or null while there is nothing to show.
// info: { address } of the relay, null if this server has none, undefined while it is not known.
export function useSharing(board) {
  const [info, setInfo] = useState()
  const [shared, setShared] = useState(fromAddress)
  const [state, setState] = useState(null) // live | offline | refused
  const publisher = useRef(null)
  const version = useRef(0)
  const last = useRef(null) // { id, board } that the room has

  useEffect(() => { relayInfo().then(setInfo, () => setInfo(null)) }, [])
  useEffect(() => {
    const onHash = () => { if (location.hash.startsWith('#join=')) setShared(fromAddress()) }
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    if (!shared || !info) return
    setState(null)
    const mine = publisher.current = publish({ ...shared, onState: setState })
    return () => { mine.leave(); publisher.current = null } // stop() takes the board out of the room, before this
  }, [shared, !info])

  const text = board && JSON.stringify(board)
  useEffect(() => {
    if (!publisher.current) return
    if (!text && last.current?.id !== shared.id) return
    const next = text ? JSON.parse(text) : { ...last.current.board }
    if (!text && next.status === 'playing') next.status = 'paused' // the person went back to Home
    last.current = { id: shared.id, board: next }
    publisher.current.update({ version: Date.now() * 100 + version.current++ % 100, ...next })
  }, [text, shared, !info])

  return {
    info, state, room: shared?.room ?? null,
    start: () => setShared(share(newRoom())),
    stop: () => { publisher.current?.stop(); save(null); setShared(null); setState(null) },
  }
}
