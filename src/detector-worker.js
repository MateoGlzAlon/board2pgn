// Runs the detector off the main thread, so a slow frame never freezes the screen.
// Every message gets one reply, in order: { events, moves? }.
import { createDetector } from './detector.js'

let detector

onmessage = ({ data }) => {
  if (data.type === 'init') {
    detector = createDetector(data.options)
    for (const san of data.moves) detector.play(san)
  } else if (data.type === 'push') {
    const events = detector.push(new Uint8ClampedArray(data.rgba), data.t) ?? []
    postMessage({ type: 'push', t: data.t, events, moves: events.some(e => e.type === 'move') ? detector.history() : null })
  } else {
    // A fix can cross with a move detected meanwhile and stop being legal: the reply shows the real list.
    try { data.type === 'play' ? detector.play(data.san) : detector.undo() } catch (e) { console.warn(e) }
    postMessage({ type: 'fix', events: [], moves: detector.history() })
  }
}
