// Homografía que lleva el cuadrado unidad (a8, h8, h1, a1) a las cuatro esquinas.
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

// Convexas y en el sentido del reloj: una cámara nunca ve a8-h8-h1-a1 al revés.
export function validCorners(corners) {
  return corners?.length === 4 && corners.flat().every(Number.isFinite) && corners.every((p, i) => {
    const q = corners[(i + 1) % 4], r = corners[(i + 2) % 4]
    return (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]) > 0
  })
}

export function cornersFromUrl(search) {
  const n = new URLSearchParams(search).get('corners')?.split(',').map(Number)
  if (n?.length !== 8) return null
  const corners = [0, 2, 4, 6].map(i => [n[i], n[i + 1]])
  return validCorners(corners) ? corners : null
}
