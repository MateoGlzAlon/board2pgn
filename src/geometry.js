// Geometría del tablero: homografía + cámara aproximada para saber qué píxeles tapa cada pieza.
// Coordenadas de tablero: x = columna 0..8 (a..h), y = fila desde arriba 0..8 (8..1), z = altura, en casillas.

const SIZE = { p: [0.30, 0.95], n: [0.36, 1.25], b: [0.35, 1.45], r: [0.37, 1.1], q: [0.38, 1.7], k: [0.38, 1.9] }

export function homography(corners) {
  // (0,0) a8, (8,0) h8, (8,8) h1, (0,8) a1
  const src = [[0, 0], [8, 0], [8, 8], [0, 8]]
  const A = []
  src.forEach(([x, y], i) => {
    const [u, v] = corners[i]
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v])
  })
  for (let i = 0; i < 8; i++) {
    let p = i
    for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r
    ;[A[i], A[p]] = [A[p], A[i]]
    if (Math.abs(A[i][i]) < 1e-9) throw new Error('Esquinas no válidas')
    for (let r = 0; r < 8; r++) {
      if (r === i) continue
      const f = A[r][i] / A[i][i]
      for (let c = i; c < 9; c++) A[r][c] -= f * A[i][c]
    }
  }
  return [...A.map((row, i) => row[8] / row[i]), 1]
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

// Devuelve project(x,y,z) -> [u,v] y la posición de la cámara en el tablero.
export function camera(corners, width, height) {
  const H = homography(corners)
  const L = Math.max(width, height), cx = width / 2, cy = height / 2
  // Quita el punto principal y escala a L
  const col = i => [(H[i] - cx * H[6 + i]) / L, (H[3 + i] - cy * H[6 + i]) / L, H[6 + i]]
  let [h1, h2, h3] = [col(0), col(1), col(2)]
  const n = Math.hypot(h1[0], h1[1], h2[0], h2[1])
  ;[h1, h2, h3] = [h1, h2, h3].map(h => h.map(v => v / n))
  // Focal por ortogonalidad; casi en vertical no se puede medir, así que tira hacia f = L.
  const a = [h1[0] * h2[0] + h1[1] * h2[1], h1[0] ** 2 + h1[1] ** 2 - h2[0] ** 2 - h2[1] ** 2]
  const b = [h1[2] * h2[2], h1[2] ** 2 - h2[2] ** 2]
  const k = 0.002
  const w = Math.min(2.8, Math.max(0.3, (k - a[0] * b[0] - a[1] * b[1]) / (a[0] ** 2 + a[1] ** 2 + k)))
  const f = 1 / Math.sqrt(w)
  let r1 = [h1[0] / f, h1[1] / f, h1[2]], r2 = [h2[0] / f, h2[1] / f, h2[2]], t = [h3[0] / f, h3[1] / f, h3[2]]
  const s = Math.sqrt(Math.hypot(...r1) * Math.hypot(...r2))
  ;[r1, r2, t] = [r1, r2, t].map(v => v.map(e => e / s))
  let r3 = cross(r1, r2)
  const eye = [-dot(r1, t), -dot(r2, t), -dot(r3, t)]
  if (eye[2] < 0) { r3 = r3.map(v => -v); eye[2] = -eye[2] }
  const project = (x, y, z) => {
    const p = [0, 1, 2].map(i => r1[i] * x + r2[i] * y + r3[i] * z + t[i])
    return [p[0] / p[2] * f * L + cx, p[1] / p[2] * f * L + cy]
  }
  return { project, eye, f: f * L }
}

export function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = pts => {
    const h = []
    for (const q of pts) {
      while (h.length > 1) {
        const [a, b] = h.slice(-2)
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break
        h.pop()
      }
      h.push(q)
    }
    return h.slice(0, -1)
  }
  return [...half(p), ...half(p.reverse())]
}

// Silueta aproximada (cono truncado) de una pieza sobre la casilla (cx, cy)
export function silhouette(project, type, sq, grow = 1) {
  const [r, h] = SIZE[type]
  const cx = sq % 8 + 0.5, cy = (sq >> 3) + 0.5, pts = []
  for (const [z, k] of [[0, 1], [0.3, 0.8], [0.75, 0.6], [1, 0.45]]) {
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6
      pts.push(project(cx + Math.cos(a) * r * k * grow, cy + Math.sin(a) * r * k * grow, h * z * Math.min(grow, 1.1)))
    }
  }
  return hull(pts)
}
