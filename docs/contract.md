# Shared contract

The app uses `src/reader.js`, which reads the squares with the trained model. It has the interface below, with these differences:
- `createDetector()` and `push()` are async, and there is no `fen()` or `pgn()`.
- `d.corners()`: where the board is now, in frame px. It is another array after the board slides.
- A `move` event says that the list changed, also when moves were changed or taken away: read `history()`.
- It never sends `ambiguous`, `gap` or `mismatch`, so the app never looks again. It sends `illegal` when more than 8 squares have not matched for 10 s.
- An undone move is not found again until the board has been seen without it for 1 s.

The rest is about the detector without a model.

The browser app and the Node tests import the same `src/detector.js`: plain JS, no DOM.

```js
import { createDetector } from './detector.js'
const d = createDetector({ width, height, corners }) // corners: [[x,y] a8, h8, h1, a1], outer corners of the 64 squares, in frame px. Also `attempt`, see below
const events = d.push(rgba, tMs)   // rgba: Uint8ClampedArray width*height*4, 8 times per second, frames 640 px wide
d.undo(); d.play(san)              // manual fixes; play also answers a doubt
d.jump(fen)                        // go on from this position and leave a gap
d.fen(); d.pgn(); d.history()      // history: [{san, from, to, t} or {gap: true, fen, t}]; pgn() only has the moves after the last gap
d.fast()                           // has the reader for fast games taken over?
```

Events:
- `{type:'state', state:'moving'|'stable', t}`
- `{type:'move', san, from, to, fen, t}`. After 15 s without a calm board in the first minute, a second reader made for fast games takes over and may change earlier moves: read `history()` after every `move`
- `{type:'ambiguous', options:[san, ...], t}`: ask the player. Also sent with hands over the board, when two moves look nearly equal; `play(san)` with one of them goes on from there
- `{type:'illegal', squares:['e4', ...], t}`: the board changed and no legal move explains it
- `{type:'gap', fen, t}`: up to 6 half moves were missed and only one position clearly fits the board. The game goes on from `fen`; otherwise the event is `illegal`. Which side moves next is the likely one, not a certain one. Never sent by the reader for fast games

Games start from the initial position with a fixed camera. Promotion defaults to a queen.

## Fixes and resuming
- `play(san)` before the first `push` resumes a game: the first stable frames show the resulting position.
- `play(san)` later accepts the move and takes the next stable board as the reference.
- `jump(fen)` works like `play`, also before the first `push`. `undo()` takes back a whole gap, and the detector does not jump to that position again.
- `undo()`: the undone move is not emitted again while the board stays the same. It is re-armed when the board changes. A different move can still be emitted or chosen with `play`.

## Looking again
`{type:'mismatch', ply, t}` says that only the first `ply` moves are trusted.
- If `ply` is less than the number of moves, a move is in doubt. In a video with a calm board, the app reads that part again with a new detector, which gets the trusted moves, `attempt: 1, 2...` and the options of `TRIES` in `src/retry.js`. The game changes only if two tries agree. If not, the first detector, which waits meanwhile, goes on, and the app tells.
- If `ply` is the number of moves, the board may just be ahead. The app only tells, if no move arrives in 5 s.
- It only tells, too, for `illegal`, with a camera, with the reader for fast games (`fast()` is true), when the move in doubt was made by hand, and when the tries of that video have taken 30 s plus half its length.

## Files per video
- Video: `samples/<name>.<ext>`, ignored by git
- `test/fixtures/<name>.pgn`: expected answer
- `test/fixtures/<name>.json`: `{ "video", "width", "height", "corners", "view":"vertical"|"diagonal", "synthetic":bool }`, corners in original video px
