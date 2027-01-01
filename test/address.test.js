import assert from 'node:assert/strict'
import test from 'node:test'
import { openOrigin } from '../src/share/address.js'

const at = url => new URL(url)

test('a game or a room opens in a page that anybody can reach', () => {
  for (const url of ['http://localhost:8080', 'https://192.168.1.20:8443', 'http://127.0.0.1:5173', 'https://172.20.0.4', 'https://mac.local:8443']) {
    assert.equal(openOrigin(at(url)), 'https://board2pgn.glzalomateo.dev', url)
  }
  assert.equal(openOrigin(at('https://chess.example.org')), 'https://chess.example.org')
  assert.equal(openOrigin(at('https://172.32.0.4')), 'https://172.32.0.4') // not a private network
})
