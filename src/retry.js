// When a video and the digital board stop matching, the app looks at that part again, slower. Here is what to try, when to stop and what to keep.
import { chessAt } from './game.js'

// back: moves taken back before looking again, as the last ones may be the wrong ones. rate: pictures per second of video.
export const TRIES = [
  { back: 0, rate: 16, speed: 0.5 },
  { back: 1, rate: 16, speed: 0.5 },
  { back: 3, rate: 24, speed: 0.25 },
]
const PAST = 2 // seconds a try has to go on after the problem

const plies = moves => { const c = chessAt(moves); return c.moveNumber() * 2 + (c.turn() === 'b') }
const id = m => m.san ?? m.fen
const same = (a, b) => a.length === b.length && a.every((m, i) => id(m) === id(b[i]))

// Every new problem has to be later in the video than the last one, so this always ends.
// After giving up, the game must have gone on too: if not, it is still the same problem.
export const mayRetry = (goal, moves, last) => !last || (goal > last.goal && (!last.failed || moves.at(-1)?.t / 1000 >= last.goal))

// The next try after `done` of them, or null. problem: { goal: second of the video, base: moves found so far, sure: how many of them are trusted, fix }
// fix: the last correction by hand { count, t, undone }. The first `count` moves and the video before second t are not looked at again.
export function nextTry({ goal, base, sure, fix }, done) {
  for (let i = done; i < TRIES.length; i++) {
    const { back, ...how } = TRIES[i], first = fix?.count ?? 0
    const moves = base.slice(0, Math.max(first, sure - back))
    const from = Math.max((moves.at(-1)?.t ?? 0) / 1000, moves.length <= first ? fix?.t ?? 0 : 0)
    if (from < goal) return { attempt: i + 1, moves, from, ...how }
  }
  return null
}

// Moves that are not trusted do not count: they may be many and invented.
const found = ({ base, sure, fix }, moves) => !same(moves, base) &&
  (sure < base.length ? plies(moves) > plies(base.slice(0, sure)) : plies(moves) >= plies(base)) &&
  !(fix?.undone && moves[fix.count] && id(moves[fix.count]) === fix.undone)

// 'on', 'won' or 'lost', after a try has read the video up to second t. Finding nothing new is losing: the notice was right.
export function verdict(problem, moves, { t, events, ended }) {
  const has = type => events.some(e => e.type === type)
  if (has('illegal') || has('mismatch')) return 'lost'
  if (has('ambiguous') || ended || t >= problem.goal + PAST) return found(problem, moves) ? 'won' : 'lost'
  return 'on'
}

// Of two tries that lost, { moves, sure, t: second where it stopped matching }: is b better? With no clear gain the first one stays.
export const isBetter = (problem, a, b) => b.t >= a.t && found(problem, b.moves) && plies(b.moves.slice(0, b.sure)) > plies(a.moves.slice(0, a.sure))
