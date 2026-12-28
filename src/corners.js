// Homography from the unit square (a8, h8, h1, a1) to the four corners.
export function boardProjection([[x0, y0], [x1, y1], [x2, y2], [x3, y3]]) {
  const sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2
  const det = dx1 * dy2 - dx2 * dy1
  const g = (sx * dy2 - dx2 * sy) / det
  const h = (dx1 * sy - sx * dy1) / det
  return (u, v) => {
    const w = g * u + h * v + 1
    return [
      ((x1 - x0 + g * x1) * u + (x3 - x0 + h * x3) * v + x0) / w,
      ((y1 - y0 + g * y1) * u + (y3 - y0 + h * y3) * v + y0) / w,
    ]
  }
}

// Convex and clockwise: a camera never sees a8-h8-h1-a1 the other way round.
export function validCorners(corners) {
  return corners?.length === 4 && corners.flat().every(Number.isFinite) && corners.every((p, i) => {
    const q = corners[(i + 1) % 4], r = corners[(i + 2) % 4]
    return (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]) > 0
  })
}

export const turnCorners = (corners, turns) => corners.map((_, i) => corners[(i + turns) % 4])

// Four taps in any order become a8, h8, h1, a1. Without `like`, White is taken to be at the bottom of the picture;
// with it, the order follows those earlier corners.
export function orderCorners(points, like) {
  const x = points.reduce((sum, p) => sum + p[0], 0) / 4, y = points.reduce((sum, p) => sum + p[1], 0) / 4
  const angle = p => Math.atan2(p[1] - y, p[0] - x)
  const clockwise = [...points].sort((a, b) => angle(a) - angle(b))
  const cost = c => like ? c.reduce((sum, p, i) => sum + Math.hypot(p[0] - like[i][0], p[1] - like[i][1]), 0) : c[0][0] + c[0][1]
  return [0, 1, 2, 3].map(turns => turnCorners(clockwise, turns)).sort((a, b) => cost(a) - cost(b))[0]
}

export function cornersFromUrl(search) {
  const n = new URLSearchParams(search).get('corners')?.split(',').map(Number)
  if (n?.length !== 8) return null
  const corners = [0, 2, 4, 6].map(i => [n[i], n[i + 1]])
  return validCorners(corners) ? corners : null
}
