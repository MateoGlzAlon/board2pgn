import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Chess } from 'chess.js'
import { configs } from '../tools/synth/configs.js'
import { makePlan } from '../tools/synth/plan.js'

const must = {
  synth_diag1: 'k', synth_diag2: 'qe', synth_diag3: 'p', synth_vert1: 'ck', synth_dura1: 'cq', synth_dura2: 'ck', synth_dura3: 'cqk',
  synth_practice1: 'ck', synth_practice2: 'k', synth_practice3: 'cq', synth_diag4: 'ck',
}

for (const [name, flags] of Object.entries(must)) test(`${name}: legal PGN and consistent script`, () => {
  const pgn = readFileSync(new URL(`./fixtures/${name}.pgn`, import.meta.url), 'utf8')
  const game = new Chess()
  game.loadPgn(pgn)
  const history = game.history({ verbose: true })
  assert.ok(history.length >= 20)
  for (const f of flags) assert.ok(history.some(m => m.flags.includes(f)), `missing ${f}`)

  // makePlan already throws if the scene does not match chess.js after each move
  const plan = makePlan(pgn, configs[name])
  assert.equal(plan.steps.length, history.length)
  const { moves } = JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'))
  moves.forEach((m, i) => assert.ok(Math.abs(m.start - plan.steps[i].start) < .01, 'the script is no longer the one of the delivered video'))
  if (configs[name].hard) {
    assert.ok(name.startsWith('synth_practice') || history.length >= 30)
    assert.ok(plan.bumpAt && plan.feints.length && plan.steps.some(s => s.hover) && plan.steps.some(s => s.nudges.length))
  }
  let t = 0
  for (const s of plan.steps) {
    assert.ok(s.start - t >= 0.8, 'there must be a pause between moves')
    for (const c of s.carries) assert.ok(c.t0 >= s.enterEnd && c.t1 > c.t0 && c.t1 <= s.exitStart)
    t = s.end
  }
})
