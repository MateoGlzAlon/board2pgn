import { Chess, DEFAULT_POSITION } from 'chess.js'
import { buildPgn, chessAt, loadGame, newGame, newId, readCurrent, removeCurrent, saveGame } from './game.js'

// All the games except the current one, the newest first.
export const LIBRARY = 'board2pgn-games'

// Also the damaged entries, which are never shown but not deleted either. Read right before each write: another tab may have changed it.
function readAll() {
  try {
    const games = JSON.parse(localStorage.getItem(LIBRARY))
    return Array.isArray(games) ? games : []
  } catch { return [] }
}

const write = games => localStorage.setItem(LIBRARY, JSON.stringify(games))

const DETAILS = ['white', 'black', 'whiteElo', 'blackElo', 'result', 'date']

const isGame = game => Array.isArray(game?.moves) && game.moves.length > 0 && game.moves.every(m => typeof (m?.gap ? m.fen : m?.san) === 'string')
  && DETAILS.every(k => typeof (game[k] ?? '') === 'string')

export function isPlayable(game) {
  try { return isGame(game) && !!chessAt(game.moves) } catch { return false }
}

// Does not play the moves, which takes 2 ms per game: whoever does must be ready for an impossible one.
export const loadGames = () => readAll().filter(game => game?.id && isGame(game))

// All of them or, if the storage is full, none.
export function keepGames(games) {
  const kept = games.filter(game => game.moves.length)
    .map(({ corners, size, fresh, ...game }) => ({ ...game, id: game.id ?? newId() })) // the corners only matter for the current game
  if (kept.length) write([...kept, ...readAll().filter(old => !kept.some(game => game.id === old?.id))])
}

// With the id of the current game it is another version of it, which gets its own id: one would replace the other later.
export const keepGame = game => keepGames([game.id && game.id === readCurrent()?.id ? { ...game, id: newId() } : game])

// Saves the game of somebody else. If the copy saved before was changed here, it stays, and this is another one.
export function saveCopy(game) {
  const current = readCurrent(), old = [current, ...readAll()].find(one => one?.id === game.id)
  const kept = key => !old[key] || old[key] === '*' || old[key] === game[key]
  const grew = () => DETAILS.every(kept) && old.moves.every((m, i) => m.san === game.moves[i]?.san && m.fen === game.moves[i]?.fen)
  if (old && !(isGame(old) && grew())) keepGame({ ...game, id: newId() })
  else if (old && old === current) saveGame(game)
  else keepGame(game)
}

// The names, the Elo or the result of a game that is not the current one.
export const editGame = (id, details) => write(readAll().map(game => game?.id === id ? { ...game, ...details } : game))

export function dropGame(id) {
  if (!id) return
  const all = readAll(), rest = all.filter(game => game?.id !== id)
  if (rest.length < all.length) write(rest)
}

// Also when it is the current one.
export function deleteGame(id) {
  dropGame(id)
  const current = readCurrent()
  if (current && current.id === id) removeCurrent()
}

// Makes it the current game, and the one that was there goes to the library. Undefined if it is not there any more.
export function openGame(id) {
  const game = [loadGame(), ...readAll()].find(game => game?.id === id && isPlayable(game))
  if (game) saveGame(game)
  return game
}

const sameAs = game => JSON.stringify([game.white, game.black, game.date, game.moves.map(m => m.san ?? m.fen)].map(v => v ?? ''))

// Keeps the games that are not there yet, and tells how many are new.
export function importGames(games) {
  const known = new Set([readCurrent(), ...readAll()].filter(isGame).map(sameAs))
  const fresh = games.filter(game => !known.has(sameAs(game)) && known.add(sameAs(game)))
  keepGames(fresh)
  return fresh.length
}

// How the games went for the player whose name has these words, or null without such a player or any result: { name, won, drawn, lost }.
export function scoreOf(games, words) {
  const score = { name: '', won: 0, drawn: 0, lost: 0 }, wanted = words.trim().toLowerCase()
  if (!wanted) return null
  for (const { white, black, result } of games) {
    const side = [white, black].findIndex(name => name?.toLowerCase().includes(wanted))
    if (side < 0) continue
    const name = [white, black][side].trim()
    if (score.name && score.name.toLowerCase() !== name.toLowerCase()) return null // two players: whose games are they?
    score.name ||= name
    if (result === '1/2-1/2') score.drawn++
    else if (result === '1-0' || result === '0-1') score[(result === '1-0') === (side === 0) ? 'won' : 'lost']++
  }
  return score.won + score.drawn + score.lost ? score : null
}

// Without the games that cannot be played, instead of failing for all of them.
export const allPgn = games => games.flatMap(game => { try { return [buildPgn(game)] } catch { return [] } }).join('\n')

// ---- reading PGN files. Not with loadPgn of chess.js, which rejects many files of other programs for their comments.

const TOKENS = /^%.*|\{[^}]*\}|;.*|\[\s*(\w+)\s*"(.*?)"\s*\]|[()]|\$\d+|[^\s(){};$]+/gm
const RESULTS = ['1-0', '0-1', '1/2-1/2', '*']

// `skipped`: games that cannot be read, or are empty.
export function gamesFromPgn(text) {
  const games = []
  let skipped = 0, last = null
  for (const { tags, sans, notes, result, depth } of split(text)) {
    try {
      const more = tags.continues && last
      if (depth) throw new Error('A variation without an end')
      const moves = movesOf(tags, sans, notes)
      const ending = [result, tags.result].find(r => r !== '*' && RESULTS.includes(r)) ?? '*'
      if (more) {
        last.moves.push(...moves)
        last.result = ending
        continue
      }
      if (!moves.length) throw new Error('No moves')
      last = { ...newGame(), moves, white: nameOf(tags.white), black: nameOf(tags.black), whiteElo: eloOf(tags.whiteelo), blackElo: eloOf(tags.blackelo), result: ending, date: dateOf(tags.date) }
      games.push(last)
    } catch {
      skipped++
      last = null
    }
  }
  return { games, skipped }
}

const NOTE = 300 // characters, as in the app

// The games of the text as { tags, sans, notes, result, depth }, without variations. notes: the comment after each move.
function split(text) {
  const games = []
  let game = null // null: the next tag or move starts one
  const start = () => { games.push(game = { tags: {}, sans: [], notes: [], result: null, depth: 0 }) }
  for (const [token, tag, value] of text.matchAll(TOKENS)) {
    if (tag) {
      if (!game || game.sans.length || game.depth) start()
      game.tags[tag.toLowerCase()] = value.replace(/\\(["\\])/g, '$1').trim()
      continue
    }
    if (token[0] === '{' && game?.sans.length && !game.depth) {
      const note = token.slice(1, -1).replace(/\[%[^\]]*\]/g, '').replace(/\s+/g, ' ').trim() // [%clk 0:01:00] is for programs
      const at = game.sans.length - 1
      if (note) game.notes[at] = [game.notes[at], note].filter(Boolean).join(' ').slice(0, NOTE)
    }
    if (/^[%{;$]/.test(token)) continue
    if (token === '(' || token === ')') {
      if (game) game.depth += token === '(' ? 1 : -1
      continue
    }
    if (game?.depth) continue
    if (RESULTS.includes(token)) {
      if (!game) continue
      game.result = token
      game = null
      continue
    }
    const san = token.replace(/^\d+\.+|^\.+|^\d+$|[!?]+$|^e\.p\.$/g, '')
    if (!san) continue
    if (!game) start()
    game.sans.push(san)
  }
  return games
}

function movesOf({ fen, continues }, sans, notes) {
  const chess = new Chess(fen || DEFAULT_POSITION)
  const gap = chess.fen() !== DEFAULT_POSITION || continues ? [{ gap: true, fen: chess.fen(), t: 0 }] : []
  return [...gap, ...sans.map((text, i) => {
    if (text === '--') throw new Error('A null move') // chess.js accepts it, but it is not a move
    const { san, from, to } = chess.move(text)
    return { san, from, to, ...notes[i] && { note: notes[i] } }
  })]
}

const eloOf = tag => /^[1-9]\d{0,3}$/.test(tag) ? tag : ''
const nameOf = tag => !tag || tag === '?' ? '' : tag

// Part of an old date can be unknown: 1972-??-??
const dateOf = (tag = '') => /^\d{4}\.(\d\d|\?\?)\.(\d\d|\?\?)$/.test(tag) ? tag.replaceAll('.', '-') : ''
