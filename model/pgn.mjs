// Reads the squares of each picture from the standard input, one JSON line {t, p, cov} each, and writes the game as PGN.
import { createInterface } from 'node:readline'
import { Chess } from 'chess.js'
import { search } from './search.mjs'

const { push, moves } = search()
let pictures = 0
for await (const line of createInterface({ input: process.stdin })) { push(JSON.parse(line)); pictures++ }
if (!pictures) throw new Error('no pictures')
const game = new Chess(), found = moves()
game.setHeader('Event', 'digichess')
const clock = s => [s / 3600, s / 60 % 60, s % 60].map(v => String(Math.floor(v)).padStart(2, '0')).join(':')
for (const { san, t } of found) {
  game.move(san)
  game.setComment(`${clock(t)} of the video`)
}
console.log(game.pgn())
console.error(`${found.length} moves in ${pictures} pictures`)
