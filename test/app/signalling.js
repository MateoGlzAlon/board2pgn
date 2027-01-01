// Stands in for the public service of PeerJS, so that the tests do not need it: it only passes messages on until two pages know each other.
export function signalling() {
  const peers = new Map()
  let down = false
  const route = context => context.routeWebSocket(url => url.hostname === '0.peerjs.com', ws => {
    const { searchParams } = new URL(ws.url()), id = searchParams.get('id'), token = searchParams.get('token')
    const say = message => ws.send(JSON.stringify(message))
    if (down) return ws.close()
    if (peers.has(id) && peers.get(id).token !== token) {
      say({ type: 'ID-TAKEN', payload: { msg: 'ID is taken' } })
      return ws.close()
    }
    peers.set(id, { ws, token, say })
    say({ type: 'OPEN' })
    ws.onMessage(text => {
      const message = JSON.parse(text), to = peers.get(message.dst)
      if (message.type === 'HEARTBEAT') return
      if (to) to.say({ ...message, src: id })
      else if (message.type === 'OFFER') say({ type: 'EXPIRE', src: message.dst, dst: id })
    })
    ws.onClose(() => { if (peers.get(id)?.ws === ws) peers.delete(id) })
  })
  return {
    route,
    stop() { down = true; for (const { ws } of peers.values()) ws.close(); peers.clear() },
    start() { down = false },
  }
}
