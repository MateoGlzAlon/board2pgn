// Runs the detector off the main thread, so a slow frame never freezes the screen.
// Every message but the first gets one reply, in order: { events, moves?, corners? }.
import { createDetector } from './detector.js'

let detector, corners

async function answer(data) {
  if (data.type === 'init') {
    detector = await createDetector(data.options)
    corners = detector.corners()
    for (const { gap, fen, san, doubt } of data.moves) gap ? detector.jump(fen) : detector.play(san, doubt)
  } else if (data.type === 'push') {
    const events = await detector.push(new Uint8ClampedArray(data.rgba), data.t) ?? []
    const moved = detector.corners() !== corners // the board slid on the table
    corners = detector.corners()
    postMessage({ type: 'push', t: data.t, events, corners: moved ? corners : null, moves: events.some(e => e.type === 'move' || e.type === 'doubt') ? detector.history() : null })
  } else {
    // A move answers one position: a double click, or a move detected meanwhile, makes it out of date.
    if (data.type === 'undo') detector.undo()
    else if (detector.history().length === data.ply) detector.play(data.san)
    postMessage({ type: 'fix', events: [], moves: detector.history() })
  }
}

// One message at a time: the model answers later. An error reaches worker.onerror and stops the rest.
let turn = Promise.resolve()
onmessage = ({ data }) => { turn = turn.then(() => answer(data)); turn.catch(e => setTimeout(() => { throw e })) }
