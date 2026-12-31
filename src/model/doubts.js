// Where a second reading of the same video, with fewer pictures, does not agree: those moves are worth checking.
// In 11 real games (604 moves) it marked about 50: three of every four were at a mistake. It found 26 to 30 of the 37 wrong moves
// and 19 to 23 of the 23 places with missed moves, depending on which pictures the second reading got.

// list, other: [{ move: 'e2e4', t }]. Whether each move of `list` is doubtful: the other reading does not have it,
// or has one more right before it. What was seen after second `until` is still too new for the slower reading.
export function doubtful(list, other, until = Infinity) {
  const same = matches(list, other), marks = list.map(() => false)
  let next = 0, told = false // told: a move since the last one that both have is already marked
  const extra = end => other.slice(next, end).some(m => m.t <= until)
  list.forEach((m, i) => {
    if (same[i] < 0) { marks[i] = m.t <= until; told ||= marks[i]; return }
    marks[i] = !told && extra(same[i])
    next = same[i] + 1
    told = false
  })
  if (list.length && !told && extra()) marks[list.length - 1] = true
  return marks
}

// For each move of `a`, its place in `b`, or -1: the longest list that both have in the same order.
function matches(a, b) {
  const best = Array.from({ length: a.length + 1 }, () => new Int16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    best[i][j] = a[i].move === b[j].move ? best[i + 1][j + 1] + 1 : Math.max(best[i + 1][j], best[i][j + 1])
  }
  const found = Array(a.length).fill(-1)
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i].move === b[j].move) found[i++] = j++
    else if (best[i + 1][j] >= best[i][j + 1]) i++
    else j++
  }
  return found
}
