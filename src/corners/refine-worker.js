// Fits the marked corners to the grid, or finds the board without them, off the main thread: it takes about 0.2 s on a computer, more on a phone.
import { findCorners } from './find-corners.js'
import { refineCorners } from './refine-corners.js'

onmessage = ({ data: { rgba, width, height, corners } }) => {
  const picture = new Uint8ClampedArray(rgba)
  postMessage(corners ? refineCorners(picture, width, height, corners) : findCorners(picture, width, height))
}
