import { useEffect, useRef, useState } from 'react'
import { boardProjection, validCorners } from './corners.js'

const CORNER_NAMES = ['a8', 'h8', 'h1', 'a1']
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

export default function Overlay({ size: [w, h], corners, editing, onChange, onComplete }) {
  const svg = useRef(null)
  const drag = useRef(null)
  const onCorner = useRef(false) // the press started on a corner: do not add another
  const [shown, setShown] = useState(w)
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setShown(entry.contentRect.width || w))
    observer.observe(svg.current)
    return () => observer.disconnect()
  }, [w])
  const px = w / shown // one screen px, in video px

  // A finger on a corner drags it; anywhere else it scrolls the page. Safari does not follow touch-action inside an SVG.
  useEffect(() => {
    const el = svg.current, hold = e => { if (e.target.closest('.corner')) e.preventDefault() }
    el.addEventListener('touchstart', hold, { passive: false })
    return () => el.removeEventListener('touchstart', hold)
  }, [])

  const point = e => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current.getScreenCTM().inverse())
    return [p.x, p.y]
  }
  const inside = (x, y) => [Math.min(Math.max(x, 0), w), Math.min(Math.max(y, 0), h)]
  const place = (i, x, y) => onChange(prev => prev.with(i, inside(x, y)))

  const events = editing && {
    onPointerDown(e) {
      const handle = e.target.closest('.corner')
      onCorner.current = !!handle
      if (!handle) return
      const i = +handle.dataset.i, [x, y] = point(e)
      drag.current = { i, dx: corners[i][0] - x, dy: corners[i][1] - y }
      svg.current.setPointerCapture(e.pointerId)
      handle.focus({ preventScroll: true })
      e.preventDefault()
    },
    onPointerMove(e) {
      if (!drag.current) return
      const { i, dx, dy } = drag.current, [x, y] = point(e)
      place(i, x + dx, y + dy)
    },
    onPointerUp() { drag.current = null },
    onPointerCancel() { drag.current = null },
    onClick(e) {
      if (onCorner.current || corners.length === 4) return
      const next = [...corners, inside(...point(e))]
      if (next.length === 4) onComplete(next)
      else onChange(next)
    },
  }

  const nudge = (e, i) => {
    const arrow = ARROWS[e.key]
    if (!arrow) return
    e.preventDefault()
    const n = e.shiftKey ? 20 : 2
    place(i, corners[i][0] + arrow[0] * n, corners[i][1] + arrow[1] * n)
  }

  return (
    <svg id="overlay" ref={svg} viewBox={`0 0 ${w} ${h}`} aria-label="Board corners" {...events}>
      {validCorners(corners) && <Grid corners={corners} editing={editing} fontSize={13 * px} />}
      {editing && corners.map(([x, y], i) => (
        <g key={i} className="corner" data-i={i} tabIndex={0} role="button" onKeyDown={e => nudge(e, i)}
          aria-label={`Corner ${corners.length === 4 ? CORNER_NAMES[i] : i + 1}. Move it with the arrow keys`} transform={`translate(${x} ${y}) scale(${px})`}>
          <circle className="hit" r="24" /><circle className="ring" r="13" /><circle className="center" r="2.5" />
        </g>
      ))}
    </svg>
  )
}

function Grid({ corners, editing, fontSize }) {
  const at = boardProjection(corners)
  let d = ''
  for (let i = 0; i <= 8; i += editing ? 1 : 8) {
    d += `M${at(i / 8, 0)}L${at(i / 8, 1)}M${at(0, i / 8)}L${at(1, i / 8)}`
  }
  const label = (text, u, v) => {
    const [x, y] = at(u / 8, v / 8)
    return <text key={text} x={x} y={y} fontSize={fontSize}>{text}</text>
  }
  return (
    <>
      <path className="grid-shadow" d={d} /><path className="grid" d={d} />
      {editing && [...'abcdefgh'].map((file, i) => label(file, i + 0.5, 8.45))}
      {editing && [1, 2, 3, 4, 5, 6, 7, 8].map(rank => label(rank, -0.45, 8.5 - rank))}
    </>
  )
}
