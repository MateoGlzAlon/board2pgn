// Speed of a video. The detector gets the same pictures at any speed up to 1x: a slower one is only easier to follow by eye.
export const MIN_SPEED = 0.1
export const MAX_SPEED = 8 // 60 pictures a second at this speed still show one about every 1/8 s
const STOPS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8]

// What was typed, with a comma or a point, as a speed between MIN_SPEED and `max`; `old` if it is not a number.
export function readSpeed(text, old, max = MAX_SPEED) {
  const n = Number(text.replace('×', '').trim().replace(',', '.') || NaN)
  return Number.isFinite(n) ? Math.min(max, Math.max(MIN_SPEED, Math.round(n * 100) / 100)) : old
}

// The next useful speed above (by = 1) or below (by = -1).
export const stepSpeed = (speed, by, max = MAX_SPEED) =>
  Math.min(max, (by > 0 ? STOPS.find(s => s > speed) : STOPS.findLast(s => s < speed)) ?? speed)
