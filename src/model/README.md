# The model

`squares.onnx` is a small convolutional network (692,348 weights, 2.8 MB). It looks at the board seen from above and says, for each square, if it is empty, white or black, and if a hand covers it. It was trained only on synthetic pictures.

It does not know the kinds of pieces: `search.js` works out the moves from the rules of chess.

## Read a video without the app

You need Docker. Run this in the root of the repository:

```sh
export DATA=/path/to/your/videos
docker compose -f src/model/training/compose.yml build reader
docker compose -f src/model/training/compose.yml run --rm reader /data/game.mp4 292,115,962,118,1062,604,232,600 > game.pgn
```

The numbers are x and y of the corners of a8, h8, h1 and a1, in pixels of the video. You can add the second where the game starts and the one where it ends.

## Train it

1. Make the pictures. They go to `samples/ai/synth/`:

   ```sh
   node src/model/training/stills.js train 5750
   node src/model/training/stills.js val 290
   ```

   The numbers are scenes, of 7 pictures each.

2. Train. If it stops, the same command goes on from the last epoch:

   ```sh
   export DATA=$PWD/samples/ai
   docker compose -f src/model/training/compose.yml build model
   docker compose -f src/model/training/compose.yml run --rm model python train.py my-run synth/train.jsonl synth/val.jsonl 20
   ```

3. Export it, then copy it over the one of the app:

   ```sh
   docker compose -f src/model/training/compose.yml run --rm model python export.py my-run
   cp samples/ai/runs/my-run/squares.onnx src/model/squares.onnx
   ```

4. Measure it with `node tools/measure/evaluate.js`.

## Files

The app uses the files of this folder. For each picture:

1. `detector-worker.js` receives it from `src/video/capture.js`.
2. `detector.js` joins the rest. Its first comment describes its interface.
3. `squares.js` follows the board and straightens it, with the help of `geometry.js`.
4. `model.js` runs the network, `squares.onnx`.
5. `search.js` chooses the game that best explains all the pictures, with the legal moves of `rules.js`.

The app does not use `training/`:

| File | What it does |
| --- | --- |
| `stills.js` | Makes the training pictures, with the 3D board of `tools/synth` |
| `net.py` | The network |
| `board.py` | Straightens and follows the board, as `squares.js` does in the app |
| `train.py`, `score.py`, `export.py` | Train it, measure it on a set of pictures and write `squares.onnx` |
| `read.py`, `pgn.js` | Read a video and write its PGN |
| `check.py` | Checks the turned pictures of the training |

## Labels

One JSON line for each picture:

```json
{"img": "synth/train/0.jpg", "w": 640, "h": 360, "corners": [[0, 0], [1, 0], [1, 1], [0, 1]], "sq": "...", "cov": "..."}
```

- `img`: path from the `DATA` folder. `w`, `h`: its size.
- `corners`: of a8, h8, h1 and a1, in pixels.
- `sq`: 64 characters, from a8 to h1: `.` empty, `w` white, `b` black, `?` unknown.
- `cov`: 64 characters: `1` covered by a hand, `0` not covered, `?` unknown.
