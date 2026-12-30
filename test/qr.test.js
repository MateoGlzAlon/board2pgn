import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { qr } from '../src/share/qr.js'

const version = rows => (rows.length - 17) / 4

// macOS read these same codes, and drew them again with every module equal.
test('the codes are the ones checked with another decoder', () => {
  const checked = {
    '889e2b3ce4abebeb': 'https://board2pgn.example/#room=ABC234', // version 3, level M
    '46f3e6d7f2957188': 'Peña ♞ 😀 漢 '.repeat(8), // version 8, level M
    '9bbb9f2f391adde7': 'board2pgn '.repeat(120), // version 25, level L
  }
  for (const [hash, text] of Object.entries(checked)) {
    const drawn = qr(text).map(row => row.map(Number).join('')).join('\n')
    assert.equal(createHash('sha256').update(drawn).digest('hex').slice(0, 16), hash)
  }
})

test('each version holds what the standard says', () => {
  const fits = (bytes, expected) => assert.equal(version(qr('a'.repeat(bytes))), expected, `${bytes} bytes`)
  for (const [i, bytes] of [14, 26, 42, 62, 84, 106, 122, 152, 180, 213, 251, 287].entries()) {
    fits(bytes, i + 1)
    fits(bytes + 1, i + 2)
  }
  fits(997, 25) // the last one in level M
  fits(998, 22)
  fits(1273, 25)
  assert.throws(() => qr('a'.repeat(1274)), RangeError)
})
