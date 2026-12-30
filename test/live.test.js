import test, { mock } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer, get } from 'node:http'
import { connect } from 'node:net'
import { createRelay } from '../server/relay.js'
import liveRelay from '../server/vite-plugin.js'
import { cleanRoom, newRoom, publish, relayInfo, watch } from '../src/live/live.js'

const ROOM = 'ABC234', A = 'boardaaa', B = 'boardbbb', KEY = 'k'.repeat(16), OTHER = 'o'.repeat(16)
const board = (sans = ['e4'], more) => ({ game: 'g1', white: 'Ann', black: 'Bob', result: '*', date: '2026-12-30', status: 'playing', moves: sans.map(san => ({ san })), ...more })

async function start(t, options) {
  const relay = createRelay(options)
  const server = createServer((req, res) => relay(req, res)).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => { relay.close(); server.close(); server.closeAllConnections() })
  const url = `http://127.0.0.1:${server.address().port}`
  const call = (method, path, key, body) => fetch(`${url}/live/${path}`, {
    method, headers: key ? { Authorization: `Bearer ${key}` } : {}, body: body && (typeof body === 'string' ? body : JSON.stringify(body)),
  }).then(res => res.status)
  return { relay, url, port: server.address().port, put: (id, body = board(), key = KEY, room = ROOM) => call('PUT', `${room}/${id}`, key, body), call }
}

// Follows a room as a browser does: next() waits for an event and gives [name, data].
async function follow(t, url, room = ROOM) {
  const req = get(`${url}/live/${room}`)
  const [res] = await once(req, 'response')
  req.on('error', () => {})
  t.after(() => req.destroy())
  const events = [], waiting = []
  let text = ''
  res.setEncoding('utf8').on('error', () => {}).on('data', chunk => {
    text += chunk
    const parts = text.split('\n\n')
    text = parts.pop()
    for (const part of parts) {
      const [, name, data] = /^event: (.*)\ndata: (.*)$/.exec(part) ?? [null, 'comment', '""']
      const event = [name, JSON.parse(data)]
      waiting.length ? waiting.shift()(event) : events.push(event)
    }
  })
  return { res, req, events, next: () => events.length ? Promise.resolve(events.shift()) : new Promise(done => waiting.push(done)) }
}

const until = async check => { while (!check()) await new Promise(done => setTimeout(done, 5)) }

test('a late viewer gets every board, then the changes, also in old moves', async t => {
  const { url, put } = await start(t)
  assert.equal(await put(A, board(['e4', 'e5'], { corners: [1], moves: [{ san: 'e4', from: 'e2', t: 0 }, { gap: true, fen: 'x', t: 1 }], version: 3 })), 204)
  assert.equal(await put(B), 204)
  const viewer = await follow(t, url)
  assert.equal(viewer.res.headers['cache-control'], 'no-store')
  assert.equal(viewer.res.headers['x-accel-buffering'], 'no')
  assert.equal(viewer.res.headers['access-control-allow-origin'], undefined)
  const [name, all] = await viewer.next()
  assert.equal(name, 'boards')
  assert.deepEqual(all[0], { ...board(), id: A, online: true, moves: [{ san: 'e4' }, { gap: true, fen: 'x' }] }) // no unknown fields
  assert.equal(all[1].id, B)
  await put(A, board(['d4', 'd5']))
  await put(A, board(['d4', 'd5'])) // the same again says nothing
  await put(B, board(['c4']))
  const [first, second] = [await viewer.next(), await viewer.next()]
  assert.deepEqual([first[0], first[1].id, first[1].moves[0].san], ['board', A, 'd4'])
  assert.deepEqual([second[0], second[1].id], ['board', B])
})

test('a board belongs to the first key', async t => {
  const { url, put, call } = await start(t)
  await put(A)
  const viewer = await follow(t, url)
  await viewer.next()
  assert.equal(await put(A, board(['d4']), OTHER), 403)
  assert.equal(await put(A, board(['d4']), 'k'.repeat(17)), 403)
  assert.equal(await call('PUT', `${ROOM}/${A}`, null, board()), 403)
  assert.equal(await call('DELETE', `${ROOM}/${A}`, OTHER), 403)
  assert.equal(await call('DELETE', `${ROOM}/${A}`, KEY), 204)
  assert.deepEqual(await viewer.next(), ['left', { id: A }])
  assert.equal(await call('DELETE', `${ROOM}/${A}`, KEY), 204)
  assert.equal(await put(A, board(), OTHER), 204) // free again
})

test('wrong addresses and shapes are refused', async t => {
  const { put, call } = await start(t)
  const wrong = [
    'null', '{', '[]', board([], { white: 'x'.repeat(81) }), board([], { result: '2-0' }), board([], { game: 7 }), board([], { date: '"]\n[A "b' }), board([], { date: 'yesterday' }), board([], { moves: {} }),
    board([], { moves: [null] }), board([], { moves: [{ san: 'x'.repeat(11) }] }), board([], { moves: [{}] }), board([], { moves: [{ gap: true }] }),
    board(Array(1001).fill('e4')),
  ]
  for (const body of wrong) assert.equal(await put(A, body), 400, JSON.stringify(body).slice(0, 80))
  assert.equal(await put(A, board(Array(1000).fill('e4'))), 204)
  assert.equal(await put(A, 'x'.repeat(70_000)), 413)
  for (const path of ['abc234', 'ABC10O', `${ROOM}/short`, `${ROOM}/${A}/x`, '']) assert.equal(await call('GET', path), 400, path)
  assert.equal(await call('POST', ROOM), 405)
  assert.equal(await call('GET', `${ROOM}/${A}`), 405)
})

test('a body that never ends is cut off', async t => {
  const { port } = await start(t)
  const socket = connect(port, '127.0.0.1').on('error', () => {})
  socket.write(`PUT /live/${ROOM}/${A} HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer ${KEY}\r\nContent-Length: 999999999\r\n\r\n${'x'.repeat(70_000)}`)
  const [answer] = await once(socket, 'data')
  assert.match(String(answer), /^HTTP\/1.1 413/)
  await once(socket, 'close')
})

test('boards, rooms, viewers and memory have a limit', async t => {
  const { url, put, call } = await start(t, { boards: 2, rooms: 2, viewers: 1, total: 700 })
  assert.equal(await put(A), 204)
  assert.equal(await put(B), 204)
  assert.equal(await put('boardccc'), 503)
  assert.equal(await put(A, board(['d4'])), 204) // it was in already
  const viewer = await follow(t, url)
  assert.equal(await call('GET', ROOM), 503)
  const waiting = await follow(t, url, 'CLUB22')
  assert.equal(await put(A, board(), KEY, 'CLUB33'), 503)
  waiting.req.destroy() // an empty room makes place for another
  let status
  await until(() => { call('PUT', `CLUB33/${A}`, KEY, board()).then(s => { status = s }); return status === 204 })
  assert.equal(await put(A, board(Array(60).fill('e4'))), 503)
  viewer.req.destroy()
})

test('a silent board goes offline, comes back and is removed after two hours', async t => {
  let now = 0
  const { relay, url, put } = await start(t, { now: () => now })
  await put(A)
  const viewer = await follow(t, url)
  await viewer.next()
  now = 49_000
  relay.sweep()
  await put(A)
  now += 50_000
  relay.sweep()
  relay.sweep()
  assert.equal((await viewer.next())[1].online, false)
  await put(A)
  assert.equal((await viewer.next())[1].online, true)
  now += 2 * 3600_000
  relay.sweep()
  assert.deepEqual(await viewer.next(), ['left', { id: A }])
})

test('a viewer that does not read is dropped, the others go on', async t => {
  const { url, port, put } = await start(t, { behind: 200_000 })
  const slow = connect(port, '127.0.0.1').on('error', () => {})
  slow.write(`GET /live/${ROOM} HTTP/1.1\r\nHost: x\r\n\r\n`)
  await once(slow, 'readable')
  slow.pause()
  let closed = false
  const good = await follow(t, url)
  await good.next()
  const { status } = await fetch(`${url}/live/info`)
  assert.equal(status, 200)
  slow.on('close', () => { closed = true })
  let last
  for (let i = 0; i < 400; i++) {
    await put(A, board(Array(1000).fill('Nbd7'), { game: String(i) }))
    last = (await good.next())[1].game
  }
  assert.equal(last, '399')
  slow.resume() // reads what the system kept, then finds the end
  await until(() => closed)
})

test('the info has the address, and other paths go to the next handler', async t => {
  const { url } = await start(t, { address: 'https://192.168.1.5:8443' })
  const here = (path, init) => fetch(url + path, init)
  assert.deepEqual(await relayInfo({ fetch: here }), { address: 'https://192.168.1.5:8443' })
  assert.equal((await here('/')).status, 404)

  let handler
  const server = { middlewares: { use: h => { handler = h } }, resolvedUrls: null }
  liveRelay().configureServer(server)
  const ask = () => { let body; handler({ url: '/live/info', method: 'GET' }, { on() {}, writeHead() {}, end: x => { body = x } }); return JSON.parse(body) }
  assert.deepEqual(ask(), { address: null })
  server.resolvedUrls = { network: ['https://10.0.0.2:4173/'] }
  assert.deepEqual(ask(), { address: 'https://10.0.0.2:4173' })
  let passed = false
  handler({ url: '/src/main.jsx' }, null, () => { passed = true })
  assert.ok(passed)
})

test('the server alone starts and stops cleanly, also with a viewer', async t => {
  const child = spawn(process.execPath, ['server/index.js'], { env: { PORT: '0', LAN_IP: '10.0.0.2', HTTPS_PORT: '8444' } })
  t.after(() => child.kill('SIGKILL'))
  const url = `http://127.0.0.1:${/\d+/.exec(await once(child.stdout, 'data'))[0]}`
  assert.deepEqual(await (await fetch(url + '/live/info')).json(), { address: 'https://10.0.0.2:8444' })
  await (await follow(t, url)).next()
  child.kill('SIGTERM')
  assert.deepEqual(await once(child, 'exit'), [0, null])
})

test('a host without a relay has no info', async () => {
  const says = (text, status) => relayInfo({ fetch: async () => new Response(text, { status }) })
  assert.equal(await says('<!doctype html>', 200), null)
  assert.equal(await says('Not found', 404), null)
  assert.equal(await says('null', 200), null)
  assert.equal(await says('{}', 200), null)
  assert.equal(await relayInfo({ fetch: async () => { throw new Error('offline') } }), undefined)
  assert.equal(await says('Bad gateway', 502), undefined, 'the relay is starting')
  assert.deepEqual(await says('{"address":null}', 200), { address: null })
})

test('room codes', () => {
  for (let i = 0; i < 50; i++) { const code = newRoom(); assert.equal(cleanRoom(code), code) }
  assert.equal(cleanRoom(' abc-2 34\n'), 'ABC234')
  assert.equal(cleanRoom('abc–234'), 'ABC234')
  for (const text of ['', null, 'ABC23', 'ABC2345', 'ABC10O', 'ABC/34']) assert.equal(cleanRoom(text), null)
})

// A server for publish() that answers when the test says so, with fake timers.
function fakeServer(t) {
  mock.timers.enable({ apis: ['setTimeout'] })
  t.after(() => mock.timers.reset())
  const calls = [], states = []
  let open = 0, most = 0
  const fetch = (url, { method, body, headers, keepalive }) => {
    if (method === 'PUT') most = Math.max(most, ++open)
    return new Promise((resolve, reject) => {
      const end = settle => async value => { if (method === 'PUT') open--; settle(value); await new Promise(setImmediate) }
      calls.push({ url, method, headers, keepalive, body: body && JSON.parse(body), answer: status => end(resolve)({ status }), fail: () => end(reject)(new Error('offline')) })
    })
  }
  return { calls, states, most: () => most, board: publish({ room: ROOM, id: A, key: KEY, fetch, onState: s => states.push(s) }), tick: ms => mock.timers.tick(ms) }
}

test('the publisher sends only the last state, one request at a time, and repeats it', async t => {
  const { calls, states, most, board: mine, tick } = fakeServer(t)
  mine.update(board(['e4']))
  mine.update({ ...board(['e4', 'e5']), corners: [1], size: 2, moves: [{ san: 'd4', from: 'd2', to: 'd4', t: 5 }] })
  tick(100)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, `/live/${ROOM}/${A}`)
  assert.equal(calls[0].headers.Authorization, `Bearer ${KEY}`)
  assert.deepEqual(calls[0].body, board([], { moves: [{ san: 'd4' }] })) // nothing private
  for (const san of ['a3', 'b3', 'c3']) { mine.update(board([san])); tick(1000) }
  assert.equal(calls.length, 1)
  await calls[0].answer(204)
  tick(100)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].body.moves[0].san, 'c3')
  await calls[1].answer(204)
  tick(19_999)
  assert.equal(calls.length, 2)
  tick(1)
  assert.deepEqual(calls[2].body, calls[1].body)
  mine.stop()
  mine.stop()
  assert.deepEqual([calls[3].method, calls[3].keepalive], ['DELETE', true])
  await calls[2].answer(204) // it could have arrived after the first DELETE
  assert.deepEqual(calls.slice(4).map(c => c.method), ['DELETE'])
  tick(60_000)
  assert.equal(calls.length, 5)
  assert.equal(most(), 1)
  assert.deepEqual(states, ['live'])
})

test('leaving keeps the board in the room, and stopping takes it out', async t => {
  for (const way of ['leave', 'stop']) {
    const { calls, board: mine, tick } = fakeServer(t)
    mine.update(board())
    tick(100)
    await calls.at(-1).answer(204)
    mine[way]()
    tick(60_000)
    assert.deepEqual(calls.map(c => c.method), way === 'stop' ? ['PUT', 'DELETE'] : ['PUT'])
    mock.timers.reset()
  }
})

test('a board sent before the page was loaded again, or being sent now, is taken out too', async t => {
  const { calls, board: mine, tick } = fakeServer(t)
  mine.update(board())
  tick(100)
  mine.stop()
  mine.leave() // the component goes away right after
  await calls[0].answer(204)
  assert.deepEqual(calls.map(c => c.method), ['PUT', 'DELETE', 'DELETE'])
  mock.timers.reset()
  const other = fakeServer(t)
  other.board.stop()
  assert.deepEqual(other.calls.map(c => c.method), ['DELETE'])
})

test('the publisher waits longer after each failure, and stops at another key', async t => {
  const { calls, states, board: mine, tick } = fakeServer(t)
  mine.update(board())
  tick(100)
  for (const wait of [1000, 2000, 4000, 8000, 16_000, 20_000, 20_000]) {
    await calls.at(-1).fail()
    const { length } = calls
    mine.update(board([`N${wait}`]))
    tick(wait - 1)
    assert.equal(calls.length, length)
    tick(1)
    assert.equal(calls.length, length + 1)
  }
  await calls.at(-1).answer(204)
  tick(20_000)
  await calls.at(-1).answer(503) // full: there can be a place later
  tick(1000)
  await calls.at(-1).answer(400) // only another board can help
  const { length } = calls
  tick(60_000)
  assert.equal(calls.length, length)
  mine.update(board(['e4']))
  tick(100)
  await calls.at(-1).answer(204)
  tick(20_000)
  await calls.at(-1).answer(403)
  mine.update(board(['d4']))
  tick(60_000)
  mine.stop()
  assert.equal(calls.length, length + 2)
  assert.deepEqual(states, ['offline', 'live', 'refused', 'live', 'refused'])
})

test('the publisher sends at once when the page is visible again', async t => {
  globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'hidden' })
  t.after(() => { delete globalThis.document })
  const { calls, board: mine, tick } = fakeServer(t)
  mine.update(board())
  tick(100)
  await calls[0].fail()
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(calls.length, 1)
  document.visibilityState = 'visible'
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(calls.length, 2)
  await calls[1].answer(204)
  mine.stop()
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(calls.filter(c => c.method === 'PUT').length, 2)
})

test('after a restart of the relay the next request brings the board back', async t => {
  const relays = [await start(t), await start(t)]
  const { calls, board: mine, tick } = fakeServer(t)
  mine.update(board(['e4']))
  tick(100)
  await calls[0].answer(await relays[0].put(A, calls[0].body))
  tick(20_000)
  await calls[1].answer(await relays[1].put(A, calls[1].body)) // a new one, empty
  const viewer = await follow(t, relays[1].url)
  assert.equal((await viewer.next())[1][0].moves[0].san, 'e4')
  mine.stop()
})

test('the viewer keeps the boards in order and opens the stream again', t => {
  mock.timers.enable({ apis: ['setTimeout'] })
  t.after(() => mock.timers.reset())
  const sources = []
  class EventSource extends EventTarget {
    readyState = 0
    constructor(url) { super(); this.url = url; sources.push(this) }
    close() { this.readyState = 2 }
    say(name, data) { this.dispatchEvent(Object.assign(new Event(name), { data: JSON.stringify(data) })) }
  }
  const seen = [], states = []
  const close = watch({ room: ROOM, EventSource, onBoards: all => seen.push(all.map(b => b.id + (b.v ?? '')).join()), onState: s => states.push(s) })
  assert.equal(sources[0].url, `/live/${ROOM}`)
  sources[0].say('open')
  sources[0].say('boards', [{ id: 'a' }, { id: 'b' }])
  sources[0].say('board', { id: 'c' })
  sources[0].say('board', { id: 'a', v: 2 })
  sources[0].say('left', { id: 'b' })
  sources[0].say('error') // the browser connects again by itself
  mock.timers.tick(60_000)
  assert.equal(sources.length, 1)
  sources[0].close()
  sources[0].say('error')
  mock.timers.tick(1000)
  assert.equal(sources.length, 2)
  sources[1].say('open')
  sources[1].say('boards', [{ id: 'c' }, { id: 'b' }, { id: 'a' }]) // another order after a restart
  close()
  assert.equal(sources[1].readyState, 2)
  mock.timers.tick(60_000)
  assert.equal(sources.length, 2)
  assert.deepEqual(seen, ['a,b', 'a,b,c', 'a2,b,c', 'a2,c', 'a,b,c'])
  assert.deepEqual(states, ['live', 'offline', 'live'])
})
