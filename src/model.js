// Loads the trained network of model/ and returns run(board, lean) -> Float32Array of 4 x 64: how much each square
// looks empty, white and black, and whether something covers it.
import * as ort from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import squares from '../model/squares.onnx?url'

export async function loadModel() {
  ort.env.wasm.numThreads = 1 // more would need special headers from the server
  ort.env.wasm.wasmPaths = { wasm }
  const session = await ort.InferenceSession.create(squares, { executionProviders: ['wasm'] })
  return async (board, lean) => {
    const out = await session.run({ board: new ort.Tensor('float32', board, [1, 3, 288, 288]), lean: new ort.Tensor('float32', lean, [1, 2, 12, 12]) })
    return out.squares.data
  }
}
