import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { boardReader, SIZE } from '../src/squares.js'

test('the app sees the board exactly as the model did in training', () => {
  // warp.json: what model/board.py makes of this same picture
  const { width, height, corners, pixels, lean } = JSON.parse(readFileSync(new URL('fixtures/warp.json', import.meta.url)))
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) rgba.set([(x * 3 + y) % 200 + 20, y * 2 % 180 + 30, (x + y * 2) % 190 + 10, 255], (y * width + x) * 4)
  const reader = boardReader(corners, width, height)
  reader.lean.forEach((v, i) => assert.ok(Math.abs(v - lean[i]) < 0.001, `lean ${i}: ${v}, ${lean[i]}`))
  const board = reader.board(rgba)
  const off = pixels.flatMap(([j, i, ...rgb]) => rgb.map((v, c) => Math.abs(board[(c * SIZE + j) * SIZE + i] - v)))
  assert.ok(Math.max(...off) < 0.03, `${Math.max(...off)}`)
})
