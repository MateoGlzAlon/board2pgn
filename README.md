# digichess

**Film a real chessboard and get a live digital board and a PGN file.**

![Four moves on a filmed board appear on the digital board and in the list of moves](docs/images/game.gif)

*A synthetic video, analyzed at 2× speed.* [Watch the full demo](demo/demo.mp4) (87 seconds) or [read the manual](demo/MANUAL.md).

## What it does

- Follows the game through a fixed camera, or from a video file.
- Shows the moves live on a digital board.
- Analyzes a video at 1× to 8×.
- Asks you when it is not sure which move was played.
- Looks again, by itself, at the part of a video where one of its moves looks wrong.
- Lets you go back in a video, change a wrong move and go on from there.
- Accepts only legal moves when you correct the game by hand.
- Saves the game as PGN, which any chess program can open.

The video never leaves your device.

## Quick start

You need [Docker](https://docs.docker.com/get-docker/).

```sh
git clone https://github.com/MateoGlzAlon/digichess.git
cd digichess
make provision     # build and start the app
```

Open `http://localhost:8080`. To stop the app, run `make deprovision`.

**On a phone:** connect it to the same Wi-Fi and open the `https://…:8443` address that `make provision` prints. The browser warns you about the certificate because it is self-signed: choose to continue.

**Port taken?** Run `make provision HTTP_PORT=8081 HTTPS_PORT=8444`.

**Without Docker:** with Node.js 22 or newer, run `npm install` and `npm run dev`, then open `http://localhost:5173`.

## How to use it

1. Set up the pieces in the initial position and fix the camera so that it sees all 64 squares. From above is best.
2. Choose **Use the camera** or **Open a video**.
3. Tap the four corners of the board, in any order. The grid fits itself. Press **Start**.
4. Play. Look at the list of moves from time to time and correct any mistake.
5. Press **Save PGN**.

![The grid fitted to the board after tapping the four corners](docs/images/corners.jpg)

## How it works

1. The four corners tell the app where each square is in the picture.
2. The app looks at 8 frames per second and waits until the hand is gone and the board is still. In fast games, when hands never leave, it follows the squares it can see and asks you when two moves look alike.
3. It compares the board with every legal move and records the one that explains the change.
4. If two moves fit, it asks. If a few moves were missed, it leaves a gap in the list and goes on from the position on the board, but only when a single position clearly fits. If nothing fits, it warns you.

There is no server and no trained model: everything is plain JavaScript in the browser, with [chess.js](https://github.com/jhlywa/chess.js) for the rules.

## Accuracy

Five full test games, one real and four synthetic (made with 3D graphics):

| Camera | Games | Exact, without help |
| --- | --- | --- |
| Above the board | 1 real, 1 synthetic | 2 of 2 |
| At an angle | 3 synthetic | 3 of 3 |

With the **Fastest** button, eight test games were exact, 4 to 7 times faster than the video. One of them, repeated 19 times, missed its last three moves once. This was measured on one Mac with Chromium.

The five games are also exact when the corners are marked up to 3 % of the picture width off. All the results: [precise corners](docs/results.md) and [rough corners](docs/results-finger.md).

## Limits

- It has not been tested on a real phone or with a physical camera. In Safari, only video files on a Mac have been tested.
- No full game filmed at an angle with a real camera has been tested.
- It can miss a move or record a wrong one. In the hardest synthetic video, with roughly marked corners, it only gets the first 18 of 38 plies (moves by one player).
- After missed moves it cannot always find the position again: not after more than 6 plies, not in fast games, and rarely with a low camera, where pieces hide the squares behind them.
- The game must start from the initial position, and the camera and the board must not move.

## Development

```sh
npm install
npm run dev     # the app, with live reload
npm test        # the tests (needs ffmpeg)
```

[CONTRIBUTING.md](CONTRIBUTING.md) explains the other tools and where everything is.

## License

[MIT](LICENSE) © 2026 Mateo González.

The chess pieces are the "Cburnett" set by Colin M.L. Burnett, under a BSD license. The app also includes chess.js (BSD) and React (MIT). Their licenses are in [NOTICE.txt](public/NOTICE.txt).
