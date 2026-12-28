# digichess

Film a real chessboard and get a live digital board and a PGN. The video never leaves your device.

- [Manual](demo/MANUAL.md)
- [Demo video](demo/demo.mp4) (84 seconds, with synthetic videos)
- [Measured results](docs/results.md): 5 of 5 test games exact. Only one is a real video; the other four are synthetic.

## Start with Docker

```sh
make provision     # build and start the app
make deprovision   # stop it and remove its container and network
make help          # list all the commands
```

- On this computer: `http://localhost:8080`
- On a phone on the same Wi-Fi: the `https://…:8443` address that `make provision` prints

If a port is taken: `make provision HTTP_PORT=8081 HTTPS_PORT=8444`.

## Start without Docker

Needs Node.js 22 or newer.

```sh
npm install
npm run dev      # on this computer: http://localhost:5173
npm run phone    # for your phone, on the same Wi-Fi
```

With `npm run phone`, open the `https://192.168…:4173` address listed as "Network" on your phone.

## Certificate warning on phones

Phones only allow the camera over HTTPS. The certificate is self-signed, so the browser warns you the first time: choose to continue (on iPhone, "Show Details", then "visit this website"). Real phones and physical cameras have not been tested yet; Safari, only with video files on a Mac.

## Use

1. Choose the camera, or a video that starts from the initial position.
2. Tap the four corners of the board, in any order. The grid fits itself; check it, and drag a corner or press Rotate if needed.
3. Play. If the app is unsure, pick the move. Check the list from time to time: it can contain a wrong move. To fix one, press Undo and make the right move on the digital board. At the end, press Save PGN.

## Development

- `make check`: checks that Node.js, npm, ffmpeg and Docker are installed.
- `npm test`: Node tests.
- `make evaluate ARGS="--help"`: options for measuring the detector. The videos are not in the repository.
- `npm run test:app [folder]`: walks through the app in Chromium and saves screenshots (needs ffmpeg).
- `npm run dev:fake`: the app with a fake detector that follows a script.
- `?corners=x,y,x,y,x,y,x,y`: corners a8, h8, h1, a1 in video px; skips calibration.

The pieces in `src/Board.jsx` are the "Cburnett" set by Colin M.L. Burnett, under a BSD license: see [NOTICE.txt](public/NOTICE.txt).
