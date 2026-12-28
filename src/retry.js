// When a video and the digital board stop matching, the app looks at that part again, slower. Here is what to try, when to stop and what to keep.
import { chessAt } from './game.js'

// back: moves taken back before looking again, as the last ones may be the wrong ones.
// rate: pictures per second of video. speed: part of the speed chosen by the person.
// later: seconds of video it starts later. One or two pictures of the file change what a difficult video gives.
// options: more options for createDetector().
export const TRIES = [
  { back: 0, rate: 8, speed: 0.5, later: 0.033, options: {} },
  { back: 1, rate: 8, speed: 0.5, later: 0.067, options: {} },
  { back: 3, rate: 8, speed: 0.5, later: 0.033, options: {} },
]
const AGREE = 2 // tries that have to come to the same position, because one alone is wrong too often
const PAST = 2 // seconds a try has to go on after the problem
const WAIT = 5 // seconds for a new move to explain the board before telling, when no move is in doubt: often it is just ahead
const SPENT = duration => 30 + duration / 2 // most seconds to spend looking again at a video of this length

const fens = moves => {
  const chess = chessAt([])
  return [chess.fen(), ...moves.map(({ gap, fen, san }) => { gap ? chess.load(fen) : chess.move(san); return chess.fen() })]
}
const plies = moves => { const c = chessAt(moves); return c.moveNumber() * 2 + (c.turn() === 'b') }
const id = m => m.san ?? m.fen
const same = (a, b) => a.length === b.length && a.every((m, i) => id(m) === id(b[i]))

// problem: { goal: second of the video, base: moves found so far, sure: how many of them are trusted, fix, fast: read with the rules for fast games }
// fix: the last correction by hand { count, t, undone }. The first `count` moves and the video before second t are not looked at again.

// Only a move in doubt is worth another look: moves that the video does not show cannot be found, and in fast games the doubt is often a false alarm.
// Every new problem has to be later in the video than the last one, so this always ends.
// After giving up, the game must have gone on too: if not, it is still the same problem.
export const mayRetry = ({ goal, base, sure, fix, fast }, last, spent, duration) =>
  !fast && sure < base.length && spent < SPENT(duration) && sure >= (fix?.count ?? 0) &&
  (!last || (goal > last.goal && (!last.failed || base.at(-1)?.t / 1000 >= last.goal)))

// Is it time to act? `asked` is the second of the event, with `sure` of `count` moves trusted.
export const isTime = (now, asked, sure, count) => sure < count || now >= asked + WAIT

// The next try, or null. tries: the ones made so far, { attempt, moves, passed }.
export function nextTry({ goal, base, sure, fix }, tries) {
  const passed = tries.filter(t => t.passed).length
  for (let i = tries.at(-1)?.attempt ?? 0; i < TRIES.length && passed + TRIES.length - i >= AGREE; i++) {
    const { back, later, ...how } = TRIES[i], first = fix?.count ?? 0
    const moves = base.slice(0, Math.max(first, sure - back))
    const from = Math.max((moves.at(-1)?.t ?? 0) / 1000, moves.length <= first ? fix?.t ?? 0 : 0) + later
    if (from < goal) return { attempt: i + 1, moves, from, ...how }
  }
  return null
}

// Moves that are not trusted do not count: they may be many and invented.
const found = ({ base, sure, fix }, moves) => !same(moves, base) && plies(moves) >= plies(base.slice(0, sure)) &&
  !(fix?.undone && moves[fix.count] && id(moves[fix.count]) === fix.undone)

// 'on', 'passed' or 'lost', after a try has read the video up to second t. Finding nothing new is losing: the notice was right.
// doubt: the mismatch of this try, if no move has come after it.
export function verdict(problem, moves, { t, events, ended, doubt }) {
  const has = type => events.some(e => e.type === type)
  if (has('illegal')) return 'lost'
  if (doubt) return ended || isTime(t, doubt.t / 1000, doubt.ply, moves.length) ? 'lost' : 'on'
  if (has('ambiguous') || ended || t >= problem.goal + PAST) return found(problem, moves) ? 'passed' : 'lost'
  return 'on'
}

// Has the last try come to the same position as enough others? One of them may be a move ahead of the other.
export function isSettled(tries) {
  const last = tries.at(-1), ends = t => fens(t.moves).slice(-2).map(fen => fen.split(' ')[0])
  if (!last?.passed) return false
  const mine = ends(last)
  return tries.filter(t => t.passed && (mine.includes(ends(t).at(-1)) || ends(t).includes(mine.at(-1)))).length >= AGREE
}
