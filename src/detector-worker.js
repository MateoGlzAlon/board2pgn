// Runs the detector off the main thread, so a slow frame never freezes the screen.
// Every message gets one reply, in order: { events, moves?, fast? }.
import { createDetector } from './detector.js'

let detector

onmessage = ({ data }) => {
  if (data.type === 'init') {
    detector = createDetector(data.options)
    for (const { gap, fen, san } of data.moves) gap ? detector.jump(fen) : detector.play(san)
  } else if (data.type === 'push') {
    const events = detector.push(new Uint8ClampedArray(data.rgba), data.t) ?? []
    postMessage({ type: 'push', t: data.t, events, fast: detector.fast?.(), moves: events.some(e => ['move', 'gap'].includes(e.type)) ? detector.history() : null })
  } else {
    // A move answers one position: a double click, or a move detected meanwhile, makes it out of date.
    if (data.type === 'undo') detector.undo()
    else if (detector.history().length === data.ply) detector.play(data.san)
    postMessage({ type: 'fix', events: [], moves: detector.history() })
  }
}
