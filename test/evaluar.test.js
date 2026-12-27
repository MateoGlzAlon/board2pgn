import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync, execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { comparar, juzgarIlegal } from '../tools/evaluar.js'

const raiz = path.resolve(import.meta.dirname, '..')

test('comparar: exacto, distinta, de más y de menos', () => {
  assert.equal(comparar(['e4', 'e5'], ['e4', 'e5']).exacto, true)
  assert.equal(comparar(['e4', 'e5'], ['e4', 'c5']).diferencia, '1... esperada e5, detectada c5')
  assert.equal(comparar(['e4'], ['e4', 'e5']).exacto, false)
  assert.equal(comparar(['e4', 'e5'], []).correctas, 0)
})

test('partida ilegal: exige aviso y ninguna jugada inventada', () => {
  assert.equal(juzgarIlegal(['f2f4', 'f7f5'], ['f2f4'], 1).ok, true)
  assert.equal(juzgarIlegal(['f2f4', 'f7f5'], ['f2f4'], 0).ok, false)
  assert.deepEqual(juzgarIlegal(['f2f4'], ['f2f4', 'f2f4'], 1).inventadas, ['f2f4'])
})

test('línea de comandos con detectores falsos', t => {
  const dir = mkdtempSync(path.join(tmpdir(), 'evaluar-'))
  t.after(() => rmSync(dir, { recursive: true }))
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=108x192:rate=8:duration=1', path.join(dir, 'v.mp4')])
  copyFileSync(path.join(raiz, 'test/fixtures/real2.pgn'), path.join(dir, 'real2.pgn'))
  const fx = video => writeFileSync(path.join(dir, 'real2.json'), JSON.stringify({
    video, width: 108, height: 192, corners: [[0, 0], [108, 0], [108, 192], [0, 192]], view: 'vertical', synthetic: false }))
  const correr = (cuerpo, pgn) => {
    const det = path.join(dir, 'det.mjs')
    writeFileSync(det, `export const createDetector = ({ width, height, corners }) => ({
      push(rgba, t) { if (width !== 640 || height !== 1138 || rgba.length !== width * height * 4 || corners[2][1] !== 1138) throw new Error('medidas'); ${cuerpo} },
      pgn: () => ${JSON.stringify(pgn)} })`)
    return spawnSync(process.execPath, [path.join(raiz, 'tools/evaluar.js'), '--detector', det, '--partidas', 'real2', '--fixtures', dir, '--samples', dir], { encoding: 'utf8' })
  }
  const bueno = readFileSync(path.join(dir, 'real2.pgn'), 'utf8')
  fx('v.mp4')

  let r = correr('return [{ type: "ambiguous" }, { type: "illegal" }]', bueno)
  assert.match(r.stdout, /27\/27 \| - \| 8 \| 8 \| EXACTO/)
  assert.equal(r.status, 0)

  r = correr('return []', '1. e4 c5 2. Nc3')
  assert.match(r.stdout, /2\/27 \| 2\. esperada Nf3, detectada Nc3 \| 0 \| 0 \| FALLO/)
  assert.equal(r.status, 1)

  r = correr('return []', '')
  assert.match(r.stdout, /0\/27/)
  assert.equal(r.status, 1)

  r = correr('throw new Error("roto")', '')
  assert.match(r.stdout, /roto.*ERROR/)
  assert.equal(r.status, 1)

  fx('no_existe.mp4')
  r = correr('return []', bueno)
  assert.match(r.stdout, /vídeo no_existe\.mp4.*FALTA/)
  assert.equal(r.status, 1)
})
