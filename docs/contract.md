# Shared contract

The browser app and the Node tests import the same `src/detector.js`: plain JS, no DOM.

```js
import { createDetector } from './detector.js'
const d = createDetector({ width, height, corners }) // corners: [[x,y] a8, h8, h1, a1], outer corners of the 64 squares, in frame px. Also `attempt`, see below
const events = d.push(rgba, tMs)   // rgba: Uint8ClampedArray width*height*4, 8 times per second, frames 640 px wide
d.undo(); d.play(san)              // manual fixes; play also answers a doubt
d.jump(fen)                        // go on from this position and leave a gap
d.fen(); d.pgn(); d.history()      // history: [{san, from, to, t} or {gap: true, fen, t}]; pgn() only has the moves after the last gap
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
In a video, after `illegal` or `{type:'mismatch', ply, t}` (only the first `ply` moves are trusted) the app reads the part before second t again with a new detector. It gets the moves so far, `attempt: 1, 2...` (0 is a normal analysis) and more pictures per second. `src/retry.js` says how many tries, from where, and which one stays. The first detector waits meanwhile and goes on if no try does better.

## Files per video
- Video: `samples/<name>.<ext>`, ignored by git
- `test/fixtures/<name>.pgn`: expected answer
- `test/fixtures/<name>.json`: `{ "video", "width", "height", "corners", "view":"vertical"|"diagonal", "synthetic":bool }`, corners in original video px
