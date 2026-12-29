import { useRef, useState } from 'react'

const STEP = 20 // px for each press of an arrow key
const LEAST = { stage: 120, board: 200 } // px

// Widths in px of the video (#stage) and the digital board that the person chose. None until then: the page decides.
export function useSizes() {
  const [sizes, setSizes] = useState({})
  const resize = (id, wanted, work) => {
    const width = one => work.querySelector('#' + one)?.offsetWidth || 0
    const style = getComputedStyle(work), columns = style.gridTemplateColumns.split(' ').map(parseFloat)
    const most = parseFloat(getComputedStyle(work.querySelector('#' + id)).maxWidth) || Infinity // what fits in the height
    const between = room => Math.max(LEAST[id], Math.min(wanted, most, room))
    if (columns.length === 1) return setSizes(old => ({ ...old, [id]: between(work.clientWidth) }))
    // Side by side: if there is no room for both, the other one shrinks.
    const video = width('stage') > 0
    const least = video ? parseFloat(style.getPropertyValue('--least')) : 0
    const list = columns[video ? 2 : 1] ?? 0
    const room = work.clientWidth - list - parseFloat(style.columnGap) * (columns.length - 1)
    if (id === 'stage') {
      const stage = between(room - LEAST.board)
      setSizes({ stage, board: Math.min(width('board'), room - Math.max(least, stage)) })
    } else {
      const board = between(room - least)
      setSizes(video ? { board, stage: Math.min(width('stage'), room - board) } : { board })
    }
  }
  const style = { '--stage': sizes.stage && `${sizes.stage}px`, '--board': sizes.board && `${sizes.board}px` }
  return { props: { style, 'data-sized': Object.keys(sizes).join(' ') || undefined }, resize, reset: () => setSizes({}) }
}

// The bar under the video or the board that changes its size.
export default function Grip({ of: id, name, sizes: { resize, reset } }) {
  const held = useRef(null) // px from the bottom edge to the pointer
  const change = (e, add) => {
    const work = e.currentTarget.closest('#work'), box = work.querySelector('#' + id).getBoundingClientRect()
    resize(id, (box.height + add(box)) * box.width / box.height, work)
  }
  return (
    <button className="grip" data-of={id} aria-label={`Size of the ${name}. Change it with the up and down arrow keys`} title="Drag to resize. Double-click for the usual size"
      onPointerDown={e => {
        e.currentTarget.setPointerCapture(e.pointerId)
        held.current = e.clientY - e.currentTarget.closest('#work').querySelector('#' + id).getBoundingClientRect().bottom
      }}
      onPointerMove={e => { if (held.current !== null) change(e, box => e.clientY - held.current - box.bottom) }}
      onPointerUp={() => { held.current = null }} onPointerCancel={() => { held.current = null }}
      onDoubleClick={reset}
      onKeyDown={e => {
        const step = { ArrowUp: -STEP, ArrowDown: STEP }[e.key]
        if (!step) return
        e.preventDefault()
        change(e, () => step)
      }} />
  )
}
