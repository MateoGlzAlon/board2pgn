# Results

Generated with `node tools/evaluate.js` at 8 frames per second.

| Game | View | Type | Correct | First difference | Doubts | Illegal | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| real2 | vertical | real | 27/27 | - | 0 | 0 | EXACT |
| synth_vert1 | vertical | synthetic | 23/23 | - | 0 | 0 | EXACT |
| synth_diag1 | diagonal | synthetic | 23/23 | - | 0 | 0 | EXACT |
| synth_diag2 | diagonal | synthetic | 23/23 | - | 0 | 0 | EXACT |
| synth_diag3 | diagonal | synthetic | 23/23 | - | 0 | 0 | EXACT |

EXACT without help: 5 of 5. "Correct" counts the plies that match in a row from the start.

Separate checks (not counted as games):

| Video | View | Detail | Doubts | Illegal | Result |
| --- | --- | --- | --- | --- | --- |
| cam_example | vertical | 6 moves recorded, invented: none | 0 | 4 | OK |
| knightvision_3s | diagonal | 1/2 plies; difference: 1... expected e7e5, detected (nothing) | 0 | 0 | OK |
| synth_practice1 | diagonal | 27/27 plies; difference: - | 0 | 0 | EXACT |
| synth_practice2 | diagonal | 25/25 plies; difference: - | 0 | 0 | EXACT |
| synth_practice3 | diagonal | 27/27 plies; difference: - | 0 | 0 | EXACT |
| synth_diag4 | diagonal | 27/27 plies; difference: - | 0 | 0 | EXACT |

cam_example is not a legal game: OK if the detector warns at least once and invents no moves. knightvision_3s lasts 3.5 s: OK if at least 1 of its 2 plies is recorded and none is wrong.

Stress tests (reported only: they do not count and do not change the exit code):

| Video | View | Detail | Doubts | Illegal | Result |
| --- | --- | --- | --- | --- | --- |
| synth_dura1 | diagonal | 33/33 plies; difference: - | 0 | 1 | EXACT |
| synth_dura2 | diagonal | 38/38 plies; difference: - | 0 | 0 | EXACT |
| synth_dura3 | diagonal | 38/38 plies; difference: - | 0 | 0 | EXACT |
