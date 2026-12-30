import { useMemo } from 'react'
import { qr } from './qr.js'

const MARGIN = 4

// Always black on white, also in dark mode: many cameras do not read the opposite.
export default function Qr({ text, label }) {
  const rows = useMemo(() => qr(text), [text])
  const size = rows.length + MARGIN * 2
  const dark = rows.flatMap((row, y) => row.flatMap((on, x) => on ? `M${x + MARGIN} ${y + MARGIN}h1v1h-1z` : [])).join('')
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label={label}>
      <rect width={size} height={size} fill="#fff" />
      <path fill="#000" d={dark} />
    </svg>
  )
}
