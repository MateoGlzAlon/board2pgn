# digichess

Film a real chessboard and get a live digital board and a PGN. The video never leaves your device.

## Start

```sh
npm install
npm run dev      # on this computer: http://localhost:5173
npm run phone    # for your phone, on the same Wi-Fi
```

With `npm run phone`, open the `https://192.168…:4173` address listed as "Network" on your phone. The certificate is self-signed, so the browser warns you the first time: choose to continue (on iPhone, "Show Details", then "visit this website"). Without HTTPS, phones do not allow the camera.

## Use

1. Choose the camera, or a video that starts from the initial position.
2. Tap the outer corners of the board in the order a8, h8, h1, a1 and adjust the grid.
3. Play. If the app is unsure, pick the move. At the end, download the PGN.

## Development

- `npm test`: Node tests.
- `npm run test:app [folder]`: walks through the app in Chromium and saves screenshots (needs ffmpeg).
- `npm run dev:fake`: the app with a fake detector that follows a script.
- `?corners=x,y,x,y,x,y,x,y`: corners a8, h8, h1, a1 in video px; skips calibration.

The pieces in `src/Board.jsx` were drawn for this project.
