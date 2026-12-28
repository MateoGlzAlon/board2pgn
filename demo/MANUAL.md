# digichess manual

digichess watches a real chessboard through a fixed camera and records the game on a digital board and in a PGN file.

## Quick start

1. Open [Docker](https://docs.docker.com/get-docker/) and run `make provision` in the project folder.
2. Open `http://localhost:8080` and choose **Use the camera** or **Open a video**.
3. Tap the outer corners of the board in this order: **a8, h8, h1, a1**. The grid fits itself. Press **Start**.
4. Play. The moves are recorded on their own.
5. Press **Download PGN**.

To stop the app, run `make deprovision`.

> **Not tested yet:** phones, Safari and physical cameras. In Chromium, video files work, and so does **Use the camera** with a simulated camera.

## Place the phone

1. Set up the pieces in the initial position.
2. Fix the phone on a stand or a shelf so that it cannot move. Do not hold it.
3. Make sure all 64 squares are in the picture. Directly above the board is best. An angle also works if the pieces do not hide each other much.
4. Avoid strong shadows and reflections on the board.
5. Do not move the phone or the board until the game ends.

## Open the app on a phone (not tested yet)

1. Connect the phone and the computer to the same Wi-Fi.
2. Run `make provision`. It prints an address like `https://192.168.1.20:8443`.
3. Open that address on the phone and accept the certificate warning.
4. Press **Use the camera** and allow access.

## Mark the corners

1. Tap the corners of the 64 squares, not of the frame. Close is enough: after the fourth tap, the grid fits itself to the board. The pieces must be in the initial position.
2. Check that the grid lines up with the squares and that White is on ranks 1 and 2.
3. If you see "The board looks turned", press **Turn the corners**.
4. If the grid is still off, drag a corner to adjust it. The app does not fit the grid again after you drag.
5. Press **Start**.

## Play

1. Make your move and take your hand away.
2. The move appears on the digital board and in the list.
3. Check the list from time to time. The app can record a wrong move without warning you.

A video must start from the initial position. It is analyzed at close to its real speed, on your device, and is never uploaded. Keep the tab visible: hiding it pauses the analysis.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| "Which move was played?" | Press the right move. A video waits for your answer. |
| "No legal move explains the change on …" | Put the pieces back as they should be, or pick the move under **Fix a move**. **Dismiss** hides the warning. A video does not wait. |
| A wrong move in the list | **Pause** → **Undo last move** → pick the right one in "Choose a move…" → **Add** → **Resume**. |
| An older wrong move | **Pause**, undo back to it, add the right moves one by one and press **Resume**. |
| A promotion to a rook, bishop or knight | The app assumes a queen. **Undo last move**, then add the right one, such as `b8=N`. |
| The grid no longer lines up | Press **Recalibrate**, adjust the corners and press **Start**. With a video, the analysis starts over and the moves are deleted. |
| `make provision` says a port is taken | Run `make provision HTTP_PORT=8081 HTTPS_PORT=8444` and open that port. |

## Replay and save

1. Use **Previous** and **Next**, or tap a move in the list.
2. Add the names and the result if you want.
3. Press **Download PGN**. Any chess program can open the file.

The browser keeps the last game. On the Home screen, **View game** opens it and **Delete and start over** removes it. Opening a new video replaces it.

## Without Docker

1. Install [Node.js](https://nodejs.org) 22 or newer.
2. Run `npm install`, then `npm run dev`.
3. Open `http://localhost:5173`.

## Limits

- The game must start from the initial position.
- It has not been tested on a real phone, in Safari or with a physical camera.
- In difficult videos the app can miss moves or record a wrong one. Check the list and fix it as shown in "If something goes wrong".

## Measured accuracy

Five full games were tested, and all five came out exact, without help:

| Game | Camera | Video | Correct plies |
| --- | --- | --- | --- |
| `real2` | above the board | real | 27 of 27 |
| `synth_vert1` | above the board | synthetic | 23 of 23 |
| `synth_diag1` | at an angle | synthetic | 23 of 23 |
| `synth_diag2` | at an angle | synthetic | 23 of 23 |
| `synth_diag3` | at an angle | synthetic | 23 of 23 |

- **The three angled games are synthetic videos, made with 3D graphics.** The only real angled video tested is a 3.5-second clip: the app recorded the first of its 2 plies.
- With the corners marked up to 3 % of the picture width off, all five games were still exact in 3 out of 3 tries each.
- Three harder synthetic videos, where the camera gets knocked and the lens bends the picture, are exact with the corners marked precisely. With corners marked roughly, `synth_dura3` fails in 3 out of 3 tries: only the first 18 of its 38 plies are right, and then the app stops and shows warnings.
- Through **Use the camera**, `real2` and `synth_diag1` were also exact. The camera was simulated: it played those videos.

A ply is one move by one player. All the results: [precise corners](../docs/results.md) and [rough corners](../docs/results-finger.md).
