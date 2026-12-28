// Fits the marked corners to the grid off the main thread: it takes about 0.2 s on a computer, more on a phone.
import { refineCorners } from './refine-corners.js'

onmessage = ({ data: { rgba, width, height, corners } }) => {
  postMessage(refineCorners(new Uint8ClampedArray(rgba), width, height, corners))
}
