import test, { afterEach, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { chessAt, buildPgn, loadGame, newGame, saveGame } from '../src/game/game.js'
import { allPgn, deleteGame, editGame, gamesFromPgn, importGames, keepGame, keepGames, loadGames, openGame, saveCopy, scoreOf } from '../src/game/library.js'

const CURRENT = 'board2pgn', LIBRARY = 'board2pgn-games'
const GAP = { gap: true, fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/2P2N2/PP1P1PPP/RNBQK2R b KQkq - 0 4', t: 3000 }
const game = (id, line = 'e4 e5') => ({ ...newGame(), id, moves: line.split(' ').map(san => ({ san })) })
const ids = () => loadGames().map(g => g.id)
const sans = ({ moves }) => moves.map(m => m.gap ? m.fen : m.san)

let kept, room // characters that fit, as in a real browser
beforeEach(() => {
  kept = new Map()
  room = Infinity
  globalThis.localStorage = {
    getItem: k => kept.get(k) ?? null,
    removeItem: k => { kept.delete(k) },
    setItem(k, v) {
      const others = [...kept].reduce((sum, [key, value]) => key === k ? sum : sum + value.length, 0)
      if (others + v.length > room) throw new DOMException('Full', 'QuotaExceededError')
      kept.set(k, v)
    },
  }
})
afterEach(() => { delete globalThis.localStorage })
const used = () => [...kept.values()].reduce((sum, v) => sum + v.length, 0)

test('a new game sends the one before to the library, without its corners', () => {
  const first = { ...game('first'), white: 'Ann', corners: [[1, 2]], size: [3, 4], fresh: false }
  saveGame(first)
  saveGame({ ...first, moves: game('', 'e4 e5 Nf3').moves })
  assert.deepEqual(ids(), [], 'the same game is only updated')
  saveGame(game('second'))
  assert.equal(loadGame().id, 'second')
  saveGame(game('third'))
  assert.deepEqual(ids(), ['second', 'first'], 'the newest first')
  const { corners, size, fresh, ...rest } = first
  assert.deepEqual(loadGames()[1], { ...rest, moves: game('', 'e4 e5 Nf3').moves })
})

test('keepGame adds or updates, and leaves out games without moves', () => {
  keepGame(game('a'))
  keepGame(game('b'))
  keepGame(game('a', 'd4'))
  keepGame({ ...newGame(), id: 'empty' })
  assert.deepEqual(ids(), ['a', 'b'])
  assert.deepEqual(sans(loadGames()[0]), ['d4'])
  const { id, ...old } = game('')
  keepGame(old)
  assert.match(ids()[0], /^[a-z0-9]{8,32}$/)
})

test('a game saved before there were ids stays the current one, and gets an id in the library', () => {
  const { id, ...old } = game('')
  kept.set(CURRENT, JSON.stringify(old))
  saveGame({ ...loadGame(), white: 'Ann' })
  assert.deepEqual([loadGame().white, loadGame().id, ids()], ['Ann', undefined, []])
  saveGame(game('new'))
  assert.equal(loadGames().length, 1)
  assert.equal(loadGames()[0].white, 'Ann')
  assert.ok(loadGames()[0].id)
})

test('undoing all the moves removes only that game', () => {
  saveGame(game('a'))
  saveGame(game('b'))
  saveGame({ ...game('b'), moves: [] })
  assert.deepEqual([kept.has(CURRENT), ids()], [false, ['a']])
})

test('opening a game changes it for the current one', () => {
  saveGame(game('a', 'd4'))
  saveGame(game('b'))
  assert.deepEqual(sans(openGame('a')), ['d4'])
  assert.deepEqual([loadGame().id, ids()], ['a', ['b']])
  assert.equal(openGame('a').id, 'a', 'it is already open')
  assert.equal(openGame('unknown'), undefined)
  assert.deepEqual([loadGame().id, ids()], ['a', ['b']])
  saveGame({ ...loadGame(), moves: [] })
  openGame('b')
  assert.deepEqual([loadGame().id, ids()], ['b', []], 'also with no current game')
})

test('deleting a game, also the current one', () => {
  saveGame(game('a'))
  saveGame(game('b'))
  saveGame(game('c'))
  deleteGame('a')
  assert.deepEqual([loadGame().id, ids()], ['c', ['b']])
  deleteGame('c')
  assert.deepEqual([kept.has(CURRENT), ids()], [false, ['b']])
  const { id, ...old } = game('')
  kept.set(CURRENT, JSON.stringify(old))
  deleteGame(undefined)
  assert.deepEqual([kept.has(CURRENT), ids()], [false, ['b']], 'an old one has no id')
  kept.set(LIBRARY, JSON.stringify([{ moves: [] }]))
  deleteGame(undefined)
  assert.equal(JSON.parse(kept.get(LIBRARY)).length, 1, 'nor do some damaged entries')
})

test('with the storage full nothing is lost, however often it is tried', () => {
  const { id, ...old } = game('', 'd4 d5 c4')
  for (const current of [old, game('current', 'd4 d5 c4')]) {
    kept.clear()
    room = Infinity
    keepGame(game('kept', 'c4'))
    saveGame(current)
    const before = [...kept]
    // From no room at all to room for the library but not for the new game
    for (room = used(); room < used() + 400; room += 20) {
      for (const change of [() => saveGame(game('new', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 b4 Bb6 a4 a6 h3 h6')), () => openGame('kept')]) {
        const all = () => [...sans(loadGame()), ...loadGames().flatMap(sans)].sort()
        const had = all()
        let failed = false
        try { change() } catch (e) {
          failed = true
          assert.equal(e.name, 'QuotaExceededError')
          assert.deepEqual([...kept].sort(), before.toSorted(), `room ${room}`)
        }
        if (!failed) assert.ok(had.every(san => all().includes(san)))
        kept = new Map(before)
      }
    }
  }
  room = used()
  assert.throws(() => keepGames([game('x'), game('y')]), { name: 'QuotaExceededError' })
  assert.deepEqual(ids(), ['kept'], 'all or none')
})

test('damaged entries are skipped one by one, and a write does not delete them', () => {
  const bad = [null, 3, {}, { id: 'x' }, { id: 'x', moves: 'e4' }, { id: 'x', moves: [] }, { id: 'x', moves: [null] }, { id: 'x', moves: [{ gap: true }] }, { ...game('x'), white: {} }, { moves: [{ san: 'e4' }] }]
  kept.set(LIBRARY, JSON.stringify([game('a'), ...bad, game('b')]))
  assert.deepEqual(ids(), ['a', 'b'])
  keepGame(game('c'))
  assert.deepEqual(ids(), ['c', 'a', 'b'])
  assert.equal(JSON.parse(kept.get(LIBRARY)).length, bad.length + 3)
  for (const text of ['nonsense', '{}', 'null', '3']) {
    kept.set(LIBRARY, text)
    assert.deepEqual(loadGames(), [])
  }
  keepGame(game('impossible', 'e4 e4'))
  saveGame(game('current'))
  assert.equal(openGame('impossible'), undefined)
  assert.equal(loadGame().id, 'current')
  assert.equal(allPgn([game('impossible', 'e4 e4'), game('good')]).match(/\[White /g).length, 1)
  kept.set(CURRENT, JSON.stringify(game('broken', 'e4 e4')))
  saveGame(game('next'))
  assert.equal(loadGame().id, 'next', 'a damaged current game does not block a new one')
})

test('two tabs with different games keep both', () => {
  const a = game('a'), b = game('b', 'd4')
  saveGame(a)
  saveGame(b) // another tab starts a game
  saveGame({ ...a, moves: game('', 'e4 e5 Nf3').moves }) // and the first one goes on
  assert.deepEqual([loadGame().id, ids()], ['a', ['b']], 'no old copy of a stays')
  saveGame({ ...b, moves: [] })
  assert.equal(loadGame().id, 'a', 'undoing all in a tab does not delete the game of the other')
  saveGame(newGame()) // what a tab does when it opens
  assert.equal(loadGame().id, 'a')
})

test('another version of the current game, saved from a link or a room, stays apart', () => {
  keepGame(game('link'))
  openGame('link')
  keepGame(game('link', 'e4 e5 Nf3'))
  saveGame(game('next'))
  assert.deepEqual(loadGames().map(g => sans(g).length), [2, 3])
})

test('a browser that saves nothing gives an error only when saving', () => {
  const fail = () => { throw new Error('denied') }
  globalThis.localStorage = { getItem: fail, setItem: fail, removeItem: fail }
  assert.deepEqual(loadGames(), [])
  assert.throws(() => saveGame(game('a')))
  saveGame(newGame())
})

// ---- PGN

test('our own export reads back as the same game, with its gaps', () => {
  const e4 = { san: 'e4' }, start = { ...GAP, fen: chessAt([]).fen() }, names = { white: 'Ann', black: '', whiteElo: '1650', blackElo: '', result: '1-0', date: '2026-12-28' }
  for (const moves of [[e4], [e4, { san: 'e5' }, GAP, { san: 'Nf6' }, { san: 'd3' }], [GAP, { san: 'Nf6' }], [e4, GAP], [GAP], [e4, GAP, { san: 'Nf6' }, start, e4]]) {
    const { games, skipped } = gamesFromPgn(buildPgn({ ...names, moves }))
    assert.deepEqual([games.length, skipped], [1, 0])
    assert.deepEqual(sans(games[0]), sans({ moves }))
    const { id, moves: read, ...rest } = games[0]
    assert.deepEqual(rest, names)
    assert.match(id, /^[a-z0-9]{8,32}$/)
    assert.equal(chessAt(read).fen(), chessAt(moves).fen())
  }
  assert.deepEqual(gamesFromPgn(buildPgn(game('', 'e4 e5'))).games[0].moves[1], { san: 'e5', from: 'e7', to: 'e5' })
})

test('the whole library reads back, and games that look the same are not joined', () => {
  const list = [game('a'), { ...game('b'), moves: [GAP, { san: 'Nf6' }] }, { ...game('c'), moves: [{ san: 'd4' }, GAP] }, game('d', 'c4')]
  const { games, skipped } = gamesFromPgn(allPgn(list))
  assert.deepEqual([games.map(sans), skipped], [list.map(sans), 0])
  assert.deepEqual([allPgn([]), gamesFromPgn('')], ['', { games: [], skipped: 0 }])
})

test('files of other programs: comments, variations, marks and odd text', () => {
  const { games, skipped } = gamesFromPgn(`% exported
\uFEFF[Event "Say \\"hi\\" [again]"]
[White "O'Neil, \\"Bob\\""]
[Black "?"]
[Date "1972.07.??"]
[WhiteElo_2 "2700"]
[Result "1-0"]

{[%clk 1:00] [White "Not a tag"] 1. d4 1-0} 1.e4 $1 {one} {two (} e5!? (1... c5 {) [Event "x"]} 2. Nf3 (2. c3 -- 3. d4) 1-0) {after}
; a line with [Event "x"] and 0-1
2. Nf3 $14 Nc6 3 . Bb5 a6 4.Bxc6 dxc6 5.0-0 1-0

[Event "Second"]
[Result "0-1"]
[Date "2026.1.5"]

1. d4 d5

[Event "No blank line before the moves"]
1. c4 *
1. Nf3 d5 1/2-1/2`.replaceAll('\n', '\r\n'))
  assert.equal(skipped, 0)
  assert.deepEqual(games.map(g => sans(g).join(' ')), ['e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 O-O', 'd4 d5', 'c4', 'Nf3 d5'])
  assert.deepEqual(games.map(g => g.result), ['1-0', '0-1', '*', '1/2-1/2'])
  assert.deepEqual([games[0].white, games[0].black, games[0].date, games[1].date], ['O\'Neil, "Bob"', '', '1972-07-??', ''])
  assert.match(buildPgn(games[0]), /\[Date "1972\.07\.\?\?"\]/)
})

test('the Elo of a PGN is read and written again', () => {
  const [game] = gamesFromPgn('[White "Ann"]\n[WhiteElo "1650"]\n[BlackElo "?"]\n\n1. e4 *').games
  assert.deepEqual([game.whiteElo, game.blackElo], ['1650', ''])
  assert.deepEqual(gamesFromPgn(buildPgn(game)).games.map(g => [g.whiteElo, g.blackElo]), [['1650', '']])
})

test('a game from another position starts with a gap that chessAt accepts', () => {
  const read = tags => gamesFromPgn(`${tags}\n\n1... Nf6 2. d3 *`).games[0]
  for (const tags of [`[SetUp "1"]\n[FEN "${GAP.fen}"]`, `[fen "${GAP.fen}"]`, `[FEN "${GAP.fen.slice(0, -4)}"]`]) {
    const { moves } = read(tags)
    assert.deepEqual([moves[0].gap, moves[0].t, moves[0].fen.split(' ').length, moves.length], [true, 0, 6, 3])
    assert.deepEqual(chessAt(moves).history(), ['Nf6', 'd3'])
  }
  assert.deepEqual(sans(gamesFromPgn(`[FEN "${chessAt([]).fen()}"]\n\n1. e4 *`).games[0]), ['e4'], 'the usual position is not a gap')
})

test('a copy grows with its game, but one that was changed here stays', () => {
  const copy = line => ({ ...game('copy', line), white: 'Ann' })
  saveCopy(copy('e4 e5'))
  saveCopy(copy('e4 e5 Nf3'))
  assert.deepEqual(loadGames().map(sans), [['e4', 'e5', 'Nf3']])
  openGame('copy') // now it is the current one
  saveCopy(copy('e4 e5 Nf3 Nc6'))
  assert.deepEqual([sans(loadGame()), ids()], [['e4', 'e5', 'Nf3', 'Nc6'], []])
  saveGame({ ...loadGame(), black: 'Bob' })
  saveCopy(copy('e4 e5 Nf3 Nc6'))
  assert.equal(loadGame().black, 'Bob')
  assert.equal(loadGames().length, 1)
  saveCopy(copy('d4')) // the move was taken back
  assert.deepEqual(loadGames().map(sans), [['d4'], ['e4', 'e5', 'Nf3', 'Nc6']])
})

test('games that cannot be read are counted, and the others stay', () => {
  const good = '[Event "a"]\n\n1. e4 *\n\n'
  const bad = ['[Event "b"]\n\n1. e4 e4 *', '[Event "b"]\n\n1. e4 (1. d4 *', '[Event "b"]\n\n1. e4 -- 2. d4 *', '[FEN "nonsense"]\n\n1. e4 *', '[Event "b"]\n\n*']
  for (const text of bad) {
    const { games, skipped } = gamesFromPgn(good + text + '\n\n' + good)
    assert.deepEqual([games.length, skipped], [2, 1], text)
  }
  assert.deepEqual(gamesFromPgn('Dear Ann, this is not a game.').games, [])
  const many = gamesFromPgn(good.repeat(203))
  assert.deepEqual([many.games.length, many.skipped], [203, 0], 'a whole library comes back')
})

test('a game that is already here is not imported twice', () => {
  kept.clear(); room = Infinity
  const { games } = gamesFromPgn('[White "Ann"]\n1. e4 e5 *\n\n[White "Ann"]\n1. e4 e5 *\n\n[White "Bob"]\n1. e4 e5 *')
  assert.equal(importGames(games), 2)
  saveGame({ ...newGame(), ...gamesFromPgn('1. d4 *').games[0] })
  assert.equal(importGames([...gamesFromPgn('1. d4 *').games, ...games]), 0)
  assert.equal(loadGames().length, 2)
})

test('the details of an earlier game change, and nothing else', () => {
  kept.clear(); room = Infinity
  keepGames([game('a'), game('b', 'd4 d5')])
  const before = loadGames()
  editGame('b', { white: 'Eve', result: '1-0' })
  assert.deepEqual(loadGames(), before.map(one => one.id === 'b' ? { ...one, white: 'Eve', result: '1-0' } : one))
})

test('the score of a player, with either colour', () => {
  const of = (white, black, result) => ({ white, black, result })
  const games = [of('Ann', 'Bob', '1-0'), of('Bob', 'ann', '1-0'), of('Ann', 'Eve', '1/2-1/2'), of('Eve', 'Ann', '*'), of('Eve', 'Bob', '1-0')]
  assert.deepEqual(scoreOf(games, 'an'), { name: 'Ann', won: 1, drawn: 1, lost: 1 })
  assert.equal(scoreOf([of('Ann', 'Anna', '1-0'), of('Anna', 'Bob', '1-0')], 'ann'), null, 'two players')
  assert.equal(scoreOf(games, ''), null)
})

test('the notes of the moves go into the PGN and come back, without what is only for programs', () => {
  const moves = [{ san: 'e4', note: 'Best by test {really}' }, { san: 'e5' }, { san: 'Nf3', note: '  ' }]
  const pgn = buildPgn({ moves, result: '*', date: '2026-12-31' })
  assert.match(pgn, /1\. e4 \{Best by test really\}/)
  assert.deepEqual(gamesFromPgn(pgn).games[0].moves.map(m => m.note), ['Best by test really', undefined, undefined])
  const other = gamesFromPgn('{Before} 1. e4 {[%clk 0:03:00]} e5 {Good [%eval 0.1]} (1... c5 {Sicilian}) {and solid} 2. Nf3 *').games[0]
  assert.deepEqual(other.moves.map(m => m.note), [undefined, 'Good and solid', undefined])
})
