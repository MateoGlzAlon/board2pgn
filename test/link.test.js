import test from 'node:test'
import assert from 'node:assert/strict'
import { chessAt } from '../src/game/game.js'
import { gameFromHash, gameToHash } from '../src/share/link.js'
import { qr } from '../src/share/qr.js'

const play = line => chessAt(line.split(' ').map(san => ({ san }))).history({ verbose: true }).map(({ san, from, to }) => ({ san, from, to }))
const GAP = { gap: true, fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/2P2N2/PP1P1PPP/RNBQK2R b KQkq - 0 4' }
const game = {
  moves: [...play('e4 e5'), GAP, { san: 'Nf6', from: 'g8', to: 'f6' }, { san: 'O-O', from: 'e1', to: 'g1' }],
  white: 'José Peña ♞', black: '', result: '1/2-1/2', date: '2026-12-30',
}
const LINK = 'AQ_VngMPSm9zw6kgUGXDsWEg4pmeAAsK_0VyMWJxazFuci9wcHBwMXBwcC8ybjUvMmIxcDMvMkIxUDMvMlAyTjIvUFAxUDFQUFAvUk5CUUsyUiBiIEtRa3EgLSAwIDQgFguv'

test('a game goes and comes back the same, with gaps, promotions and castling', () => {
  assert.deepEqual(gameFromHash(gameToHash(game)), game)
  assert.deepEqual(gameFromHash('#game=' + gameToHash(game)), game)
  const promoted = { ...game, moves: play('a4 b5 axb5 a6 bxa6 Bb7 axb7 Nc6 bxa8=N d5') }
  assert.deepEqual(gameFromHash(gameToHash(promoted)), promoted)
  assert.deepEqual(gameFromHash(gameToHash({ ...game, moves: [] })).moves, [])
  assert.match(gameToHash(game), /^[\w-]+$/)
})

test('it leaves out all that is private, and long names are cut', () => {
  const full = { ...game, id: 'abc', corners: [[1, 2]], size: 3, white: '♞'.repeat(50), moves: play('e4').map(m => ({ ...m, t: 9 })) }
  assert.deepEqual(gameFromHash(gameToHash(full)), { ...game, white: '♞'.repeat(40), moves: play('e4') })
})

test('dates come back the same, also old or unknown ones', () => {
  for (const date of ['1960-05-01', '1972-07-??', '1851-??-??', '2026-12-31', '']) assert.equal(gameFromHash(gameToHash({ ...game, date })).date, date)
  assert.equal(gameFromHash(gameToHash({ ...game, date: 'yesterday' })).date, '')
})

test('a damaged link gives null', () => {
  const hash = gameToHash(game)
  for (let i = 0; i < hash.length; i++) assert.equal(gameFromHash(hash.slice(0, i)), null, `cut at ${i}`)
  for (const bad of [undefined, null, 7, '', '#', '#game=', 'ñ', '%%%', 'A'.repeat(1e6), 'x' + hash, hash.replace('A', 'B')]) assert.equal(gameFromHash(bad), null)
})

test('a link made by hand, with a good checksum, cannot break anything', () => {
  const sealed = bytes => {
    let sum = 0x811c9dc5
    for (const byte of bytes) sum = Math.imul(sum ^ byte, 0x01000193)
    sum ^= sum >>> 16
    return btoa(String.fromCharCode(...bytes, sum >> 8 & 255, sum & 255)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
  }
  const start = [1, 0, 0, 0, 0]
  assert.deepEqual(gameFromHash(sealed([...start, 0, 0])).moves, [])
  const bad = {
    'another version': [2, 0, 0, 0, 0, 0, 0], 'no names': start, 'an unknown result': [1, 0, 0, 0, 9, 0, 0], 'a month that does not exist': [1, 15, 213, 160, 0, 0, 0],
    'a name past the end': [...start, 200, 65], 'not UTF-8': [...start, 1, 255, 0], 'a move that does not exist': [...start, 0, 0, 20],
    'a gap without position': [...start, 0, 0, 255], 'a bad position': [...start, 0, 0, 255, 2, 65, 65],
  }
  for (const [what, bytes] of Object.entries(bad)) assert.equal(gameFromHash(sealed(bytes)), null, what)
  let x = 1
  for (let i = 0; i < 300; i++) gameFromHash(sealed([...start, 0, 0, ...Array.from({ length: 20 }, () => (x = x * 48271 % 2147483647) % 256)]))
})

test('a link made before still opens', () => {
  assert.deepEqual(gameFromHash(LINK), game)
})

test('60 moves with names fit in a QR code of version 12', () => {
  const shuffle = 'Nf3 Nf6 Nc3 Nc6 Ng1 Ng8 Nb1 Nb8 '.repeat(15).trim()
  const hash = gameToHash({ ...game, moves: play(shuffle), white: 'Magnus Carlsen', black: 'Praggnanandhaa Rameshbabu' })
  assert.equal(play(shuffle).length, 120)
  assert.ok(qr('https://' + 'a'.repeat(32) + '/#game=' + hash).length <= 12 * 4 + 17)
})

test('each link that can be written can be read, and fits in a QR code', () => {
  const long = plies => ({ ...game, white: '', moves: play('Nf3 Nf6 Ng1 Ng8 '.repeat(plies / 4).trim()) })
  const hash = gameToHash(long(888)) // with the 9 other bytes, and moves in fours, all that fits
  assert.equal(gameFromHash(hash).moves.length, 888)
  assert.doesNotThrow(() => qr('https://' + 'a'.repeat(32) + '/#game=' + hash))
  assert.throws(() => gameToHash(long(892)), RangeError)
})
