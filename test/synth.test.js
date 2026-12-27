import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Chess } from 'chess.js'
import { configs } from '../tools/synth/configs.js'
import { makePlan } from '../tools/synth/plan.js'

const must = { synth_diag1: 'k', synth_diag2: 'qe', synth_diag3: 'p', synth_vert1: 'ck' }

for (const [name, flags] of Object.entries(must)) test(`${name}: PGN legal y guion coherente`, () => {
  const pgn = readFileSync(new URL(`./fixtures/${name}.pgn`, import.meta.url), 'utf8')
  const game = new Chess()
  game.loadPgn(pgn)
  const history = game.history({ verbose: true })
  assert.ok(history.length >= 20)
  for (const f of flags) assert.ok(history.some(m => m.flags.includes(f)), `falta ${f}`)

  // makePlan ya lanza si la escena no coincide con chess.js tras cada jugada
  const plan = makePlan(pgn, configs[name])
  assert.equal(plan.steps.length, history.length)
  let t = 0
  for (const s of plan.steps) {
    assert.ok(s.start - t >= 0.8, 'debe haber reposo entre jugadas')
    for (const c of s.carries) assert.ok(c.t0 >= s.enterEnd && c.t1 > c.t0 && c.t1 <= s.exitStart)
    t = s.end
  }
})
