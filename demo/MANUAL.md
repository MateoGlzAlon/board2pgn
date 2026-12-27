# digichess manual

digichess watches a real chessboard through a fixed camera and records the game on a digital board and in a PGN file.

## Quick start

1. Open [Docker](https://docs.docker.com/get-docker/) and run `make provision` in the project folder.
2. Open `http://localhost:8080` and choose **Use the camera** or **Open a video**.
3. Tap the outer corners of the board in this order: **a8, h8, h1, a1**. Press **Start**.
4. Play. The moves are recorded on their own.
5. Press **Download PGN**.

To stop the app, run `make deprovision`.

> **Not tested yet:** phones, live cameras and Safari. The main steps were checked in Chromium with video files.

## Place the phone

1. Set up the pieces in the initial position.
2. Fix the phone on a stand or a shelf so that it cannot move. Do not hold it.
3. Make sure all 64 squares are in the picture. Directly above the board is best. An angle also works if the pieces do not hide each other much.
4. Avoid strong shadows and reflections on the board.
5. Do not touch the phone or the board until the game ends.

## Open the app on a phone (not tested yet)

1. Connect the phone and the computer to the same Wi-Fi.
2. Run `make provision`. It prints an address like `https://192.168.1.20:8443`.
3. Open that address on the phone and accept the certificate warning.
4. Press **Use the camera** and allow access.

## Mark the corners

1. Tap the corners of the 64 squares, not of the frame.
2. Check that the grid lines up with the squares and that White is on ranks 1 and 2.
3. Drag a corner to adjust it.
4. Press **Start**.

## Play

1. Make your move and take your hand away.
2. The move appears on the digital board and in the list.

A video must start from the initial position. It is analyzed at close to its real speed, on your device, and is never uploaded. Keep the tab visible: hiding it pauses the analysis.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| "Which move was played?" | Press the right move. A video waits for your answer. |
| "No legal move explains the change on …" | Put the pieces back as they should be, or pick the move under **Fix a move**. **Dismiss** hides the warning. A video does not wait. |
| A wrong move | **Pause** → **Undo last move** → pick the right one in "Choose a move…" → **Add** → **Resume**. |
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
- Most of the angled views were tested with synthetic videos, not real ones.
- **PENDING:** measured accuracy, from `docs/results.md`.
