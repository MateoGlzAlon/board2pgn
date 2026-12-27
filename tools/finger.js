// Repeatable imitation of a person marking the corners with a finger.

export function randomFrom(seed) {
  return () => (seed = seed * 16807 % 2147483647) / 2147483647
}

// Moves each corner in a random direction, by at most `reach` px.
export function markByFinger(corners, reach, random) {
  return corners.map(([x, y]) => {
    const a = random() * 2 * Math.PI, r = Math.sqrt(random()) * reach
    return [x + Math.cos(a) * r, y + Math.sin(a) * r]
  })
}
