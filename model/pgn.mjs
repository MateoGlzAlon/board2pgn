// Reads the squares of each picture from the standard input, one JSON line {t, p, cov} each, and writes the game as PGN.
import { createInterface } from 'node:readline'
import { Chess } from 'chess.js'
import { search } from './search.mjs'

const frames = []
for await (const line of createInterface({ input: process.stdin })) frames.push(JSON.parse(line))
if (!frames.length) throw new Error('no pictures')
const game = new Chess()
game.setHeader('Event', 'digichess')
const { moves } = search(frames)
const clock = s => [s / 3600, s / 60 % 60, s % 60].map(v => String(Math.floor(v)).padStart(2, '0')).join(':')
for (const { san, t } of moves) {
  game.move(san)
  game.setComment(`${clock(t)} of the video`)
}
console.log(game.pgn())
console.error(`${moves.length} moves in ${frames.length} pictures`)
