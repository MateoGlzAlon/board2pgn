# digichess manual

digichess watches a real chessboard through a fixed camera and records the game on a digital board and in a PGN file.

## Quick start

1. Open [Docker](https://docs.docker.com/get-docker/) and run `make provision` in the project folder.
2. Open `http://localhost:8080` and choose **Use the camera** or **Open a video**.
3. Tap the four corners of the board, in any order. The grid fits itself. Press **Start**.
4. Play. The moves are recorded on their own.
5. Press **Save PGN**, then **Download PGN**.

To stop the app, run `make deprovision`.

> **Not tested yet:** phones and physical cameras. Video files work in Chromium and in Safari's engine on a Mac. **Use the camera** works in Chromium with a simulated camera.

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

1. Tap the four corners of the 64 squares, in any order. The wooden edge does not count. Close is enough.
2. With the pieces in the initial position, the grid fits itself to the board and turns to put White on ranks 1 and 2.
3. If White is not on ranks 1 and 2, press **Rotate** until it is.
4. If the grid is off, drag a ring to move that corner.
5. Press **Start**.

If you cannot tap the corners, press **Place them for me**, drag each ring to a corner and press **Fit the grid**.

If the game already has moves, the grid does not fit itself. Check it with extra care.

## Play

1. Make your move and take your hand away.
2. The move appears on the digital board and in the list. The status changes to the next player, such as "Black to move".
3. Check the list from time to time. The app can record a wrong move without warning you.

A video must start from the initial position. It is analyzed on your device and is never uploaded. Keep the tab visible: hiding it pauses the analysis.

To analyze a video sooner, set a speed of up to 8× next to **Pause**: use the arrows or type it. **Fastest** (two arrows on narrow screens) goes straight to 8×. If your device cannot keep up, it goes as fast as it can. Safari cannot go above 2×; for more, use Chrome. If the app has a question, it still stops and waits for your answer. The speed goes down to 0.1×. If moves are missing at high speed, change to 1×, go back to the last right move and press **Go on**.

If the real board stops matching the digital one, the app tells you. In a video, if one of the moves in the list looks wrong, it first looks at that part again by itself, slower, up to three times. Meanwhile you can pause, look back or add a move by hand. The game only changes if two of those times agree. It does not look again for moves that the video does not show, in fast games with hands always over the board, or at a move you made by hand.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| "Which move was played?" | Press the right move. If it is not there, use **Add move**. **None of these** hides the question without adding a move. A video waits for your answer; a camera does not. |
| "The real board does not match the digital one…" | Put the pieces back as they should be, or press the move that was played. **Ignore** hides the warning. A video does not wait. |
| A wrong move, in a video | Press that move in the list, or drag the line under the video. Press **Change** and drag the right piece on the digital board. The video goes on from there and looks for the later moves again. |
| A wrong move, with the camera | **Pause** → **Undo** until that move is gone → make the right moves on the digital board → **Resume**. |
| A missing move | Go to the moment after it, press **Add move** and make it on the digital board. With the camera, moves can only be added at the end. |
| "…it is not a legal move" | That piece cannot go there, so nothing changes. Try again or press **Cancel**. |
| A promotion to a rook, bishop or knight | The app assumes a queen. Correct it like any other wrong move: when you move the pawn, the app asks for the piece. |
| The grid no longer lines up | Press **Recalibrate** (with videos and on narrow screens, only an icon with four corners), adjust the corners and press **Start**. With a video, the analysis starts over and the moves are deleted. |
| **Undo** is disabled or missing | You are looking at one of the moves. Press the last arrow button under the board. |
| The camera or the video does not open | Press **Cancel** and try again. |
| `make provision` says a port is taken | Run `make provision HTTP_PORT=8081 HTTPS_PORT=8444` and open that port. |

To make a move, drag the piece, or press it and then its square. To see an earlier moment of a video without changing anything, press a move; the last arrow button goes back to where the analysis was.

## Replay and save

1. Use the left and right arrow keys or the arrow buttons under the board, or press a move in the list.
2. Press **Save PGN** and add the names and the result if you want.
3. Press **Download PGN**. Any chess program can open the file.

The browser keeps the last game. On the Home screen:

- **View game** opens it.
- **Continue with the camera** goes on from the last position. When you press **Start**, the app shows that position. Set up the real pieces like that and press **Yes, continue**.
- **Delete** removes it.
- **Use the camera** and **Open a video** start a new game. The app asks first, and the first move of the new game replaces the saved one.

## Without Docker

1. Install [Node.js](https://nodejs.org) 22 or newer.
2. Run `npm install`, then `npm run dev`.
3. Open `http://localhost:5173`.

## Limits

- The game must start from the initial position.
- It has not been tested on a real phone or with a physical camera. In Safari, only video files on a Mac have been tested.
- If a video is damaged in its last 4 seconds, Safari may finish without a warning. Check the last moves.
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
