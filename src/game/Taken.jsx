import { SHAPES } from './Board.jsx'
import { NAMES, SIDES, takenPieces } from './game.js'

// The pieces that each side has taken, as small drawings.
export default function Taken({ chess }) {
  const taken = takenPieces(chess)
  if (!taken.w.length && !taken.b.length) return null
  return (
    <div id="taken">
      {['w', 'b'].map(side => taken[side].length > 0 && (
        <span key={side} role="img" aria-label={`${SIDES[side]} has taken ${taken[side].map(type => NAMES[type]).join(', ')}`}>
          {taken[side].map((type, i) => (
            <svg key={i} viewBox="4 4 37 37" data-next={i > 0 && taken[side][i - 1] !== type || undefined}><g className={`piece ${side === 'w' ? 'b' : 'w'}`}>{SHAPES[type]}</g></svg>
          ))}
        </span>
      ))}
    </div>
  )
}
