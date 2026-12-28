import test from 'node:test'
import assert from 'node:assert/strict'
import { Chess } from 'chess.js'
import { spawnSync, execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { compare, judgeIllegal, worstOf } from '../tools/evaluate.js'

const root = path.resolve(import.meta.dirname, '..')

test('compare: exact, different, extra and missing moves', () => {
  assert.equal(compare(['e4', 'e5'], ['e4', 'e5']).exact, true)
  assert.equal(compare(['e4', 'e5'], ['e4', 'c5']).difference, '1... expected e5, detected c5')
  assert.equal(compare(['e4'], ['e4', 'e5']).exact, false)
  assert.equal(compare(['e4', 'e5'], []).correct, 0)
})

test('illegal game: needs a warning and no invented moves', () => {
  assert.equal(judgeIllegal(['f2f4', 'f7f5'], ['f2f4'], 1).ok, true)
  assert.equal(judgeIllegal(['f2f4', 'f7f5'], ['f2f4'], 0).ok, false)
  assert.deepEqual(judgeIllegal(['f2f4'], ['f2f4', 'f2f4'], 1).invented, ['f2f4'])
})

test('finger marks: reports the worst run and how many were right', () => {
  const runs = [{ status: 'EXACT', correct: 9 }, { status: 'FAIL', correct: 5 }, { status: 'FAIL', correct: 3 }]
  assert.deepEqual(worstOf(runs), { status: 'FAIL', correct: 3, marks: '1/3' })
  assert.equal(worstOf([runs[0], { status: 'ERROR' }]).status, 'ERROR')
  assert.equal(worstOf([runs[0], runs[0]]).marks, '2/2')
})

test('command line with fake detectors', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'evaluate-'))
  t.after(() => rmSync(dir, { recursive: true }))
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=108x192:rate=8:duration=1', path.join(dir, 'v.mp4')])
  const fixture = (name, video) => {
    copyFileSync(path.join(root, 'test/fixtures/real2.pgn'), path.join(dir, `${name}.pgn`))
    writeFileSync(path.join(dir, `${name}.json`), JSON.stringify({
      video, width: 108, height: 192, corners: [[0, 0], [108, 0], [108, 192], [0, 192]], view: 'vertical', synthetic: false }))
  }
  const movesOf = pgn => { const c = new Chess(); c.loadPgn(pgn); return c.history({ verbose: true }).map(({ san, from, to }) => ({ san, from, to })) }
  const run = (body, pgn, games = 'real2', extra = []) => {
    const det = path.join(dir, 'det.mjs')
    writeFileSync(det, `export const createDetector = ({ width, height, corners }) => ({
      push(rgba, t) { if (width !== 640 || height !== 1138 || rgba.length !== width * height * 4 || !(Math.abs(corners[2][1] - 1138) <= ${extra.length ? 19.2 : 0})) throw new Error('size'); ${body} },
      history: () => ${JSON.stringify(movesOf(pgn))} })`)
    return spawnSync(process.execPath, [path.join(root, 'tools/evaluate.js'), '--detector', det, '--games', games, '--fixtures', dir, '--samples', dir, ...extra], { encoding: 'utf8' })
  }
  fixture('real2', 'v.mp4')
  const good = readFileSync(path.join(dir, 'real2.pgn'), 'utf8')

  let r = run('return [{ type: "ambiguous" }, { type: "illegal" }]', good)
  assert.match(r.stdout, /27\/27 \| - \| 8 \| 8 \| EXACT/)
  assert.equal(r.status, 0)

  // finger marks: three different ones, the same ones for the same seed
  const seen = seed => {
    const out = run('if (t === 0) console.error("CORNERS", JSON.stringify(corners)); return []', good, 'real2', ['--finger', '--seed', seed])
    assert.match(out.stdout, /27\/27 \| - \| 0 \| 0 \| 3\/3 \| EXACT/)
    return out.stderr.match(/CORNERS .*/g).sort()
  }
  const marks = seen('1')
  assert.equal(new Set(marks).size, 3)
  assert.deepEqual(seen('1'), marks)
  assert.notDeepEqual(seen('2'), marks)

  r = run('return []', '1. e4 c5 2. Nc3')
  assert.match(r.stdout, /2\/27 \| 2\. expected Nf3, detected Nc3 \| 0 \| 0 \| FAIL/)
  assert.equal(r.status, 1)

  r = run('return []', '')
  assert.match(r.stdout, /0\/27/)
  assert.equal(r.status, 1)

  r = run('throw new Error("broken")', '')
  assert.match(r.stdout, /broken.*ERROR/)
  assert.equal(r.status, 1)

  fixture('synth_dura1', 'v.mp4')
  r = run('return []', '', 'synth_dura1,synth_dura3,synth_diag3')
  assert.match(r.stdout, /synth_dura1 .*0\/27.*FAIL/)
  assert.match(r.stdout, /synth_dura3 .*not run.*RESERVED/)
  assert.match(r.stdout, /synth_diag3 .*not run.*RESERVED/)
  assert.equal(r.status, 0)

  fixture('real2', 'nowhere.mp4')
  r = run('return []', good)
  assert.match(r.stdout, /video nowhere\.mp4.*MISSING/)
  assert.equal(r.status, 1)
})
