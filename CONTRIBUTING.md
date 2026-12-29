# Contributing

## Set up

You need Node.js 22 or newer. The tests and tools also need [ffmpeg](https://ffmpeg.org) and a browser for the automatic checks:

```sh
npm install
npx playwright install chromium
```

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Runs the app at `http://localhost:5173` |
| `npm run dev:fake` | Runs the app with a fake detector that follows a script |
| `npm run phone` | Serves the app over HTTPS on port 4173, for a phone on the same Wi-Fi |
| `npm test` | Runs the Node tests |
| `npm run test:app [folder]` | Walks through the app in Chromium and saves screenshots |
| `node tools/evaluate.js --help` | Measures the detector on the test videos |
| `make help` | Lists the Docker and setup commands |

Add `?corners=x,y,x,y,x,y,x,y` to the address to skip marking the corners. The order is a8, h8, h1, a1, in video px.

## Where things are

- `src/reader.js`: finds the moves with the model. `src/squares.js` straightens the board and `model/search.mjs` chooses the game.
- `src/detector.js`: the detector without a model, only used by `tools/evaluate.js`. [docs/contract.md](docs/contract.md) describes how the app talks to both.
- `src/refine-corners.js`: fits the grid to the board.
- `src/App.jsx`: the screens. `src/capture.js`: the camera, the video files and the analysis loop.
- `test/fixtures`: the correct moves and corners of each test video.
- `tools/synth`: makes the synthetic videos.
- `tools/record-demo.js` and `tools/screenshots.js`: make the demo and the README pictures.

## Before you send a change

1. Run `npm test` and `npm run test:app`.
2. If you change the detector or the corner fitting, measure it too: `node tools/evaluate.js --games synth_diag1,synth_vert1`.
3. Do not add videos that you have no permission to share.

The test videos are not in the repository, and the real ones cannot be shared. You can make the synthetic ones on a Mac, for example with `node tools/synth/render.js synth_diag1`.
