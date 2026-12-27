# digichess manual

> **DRAFT.** Written from the app's interface and rehearsed with a synthetic video.
> **PENDING** marks what still has to be checked in the final app.

digichess watches a real chessboard through a fixed camera and records the game on a digital board and in a PGN file.

## 1. Start it

1. Install [Node.js](https://nodejs.org) and open a terminal in the project folder.
2. Run `npm install`.
3. Run `npm run dev`.
4. Open `http://localhost:5173` in Chrome or Safari. **PENDING: Safari.**

**With Docker: PENDING.** To be written once it has been tested.

**On your phone** (**PENDING**: this whole block):

1. Connect the phone and the computer to the same Wi-Fi.
2. Run `npm run phone`.
3. On the phone, open the `https://…:4173` address shown as "Network".
4. Accept the browser's certificate warning.

## 2. Place the camera

1. Set up the pieces in the initial position.
2. Rest the camera where it sees all 64 squares, from above or at an angle.
3. Do not move it during the game.

**PENDING:** which angles work well, from `docs/results.md`.

## 3. Choose the camera or a video

- **Use the camera:** allow access when the browser asks. **PENDING.**
- **Open a video:** choose a file that starts from the initial position.

The video is analyzed on your device and is never uploaded.

## 4. Mark the corners

1. Tap the outer corners of the 64 squares, not of the frame, in this order: **a8, h8, h1, a1**.
2. Check that the grid lines up with the squares and that White is on ranks 1 and 2.
3. If it does not line up, drag the corners. **PENDING.**
4. Press **Start**.

## 5. Play

1. Make your move and take your hand away.
2. The move appears on the digital board and in the list.

A video is analyzed at close to its real speed. Keep the tab visible: hiding it pauses the analysis.

## 6. If something goes wrong

| What you see | What to do |
| --- | --- |
| "Which move was played?" | Press the right move. A video waits for your answer. |
| "No legal move explains the change…" | Fix the board or pick the move. **PENDING.** |
| A wrong move | **Pause** → **Undo last move** → pick the right one in "Choose a move…" → **Add** → **Resume**. |
| The camera has moved | Press **Recalibrate** and mark the corners again. With a video, the analysis starts over. **PENDING.** |

## 7. Save and replay the game

1. Use **Previous** and **Next**, or tap a move in the list, to go through the game.
2. Add the names and the result if you want.
3. Press **Download PGN**. Any chess program can open the file.

The game is saved in the browser. To return to it, press **View game** on the Home screen. **PENDING.**

## Limits

- The game must start from the initial position.
- **PENDING:** promoting to a piece other than a queen.
- **PENDING:** measured accuracy, to be copied from `docs/results.md`.
