# Results

Made with `node tools/measure/evaluate.js`: each video goes through the detector at 8 frames per second, with the corners marked precisely and without any help. A move is made by one player.

| Game | Camera | Video | Moves found | Extra moves | Right from the start | Exact |
| --- | --- | --- | --- | --- | --- | --- |
| real2 | vertical | real | 27 of 27 | 0 | 27 | yes |
| synth_diag1 | diagonal | synthetic | 23 of 23 | 0 | 23 | yes |
| synth_diag2 | diagonal | synthetic | 23 of 23 | 0 | 23 | yes |
| synth_diag3 | diagonal | synthetic | 23 of 23 | 0 | 23 | yes |
| synth_diag4 | diagonal | synthetic | 25 of 27 | 0 | 25 | no |
| synth_dura1 | diagonal | synthetic | 33 of 33 | 0 | 33 | yes |
| synth_dura2 | diagonal | synthetic | 31 of 38 | 3 | 8 | no |
| synth_dura3 | diagonal | synthetic | 38 of 38 | 0 | 38 | yes |
| synth_practice1 | diagonal | synthetic | 27 of 27 | 0 | 27 | yes |
| synth_practice2 | diagonal | synthetic | 25 of 25 | 0 | 25 | yes |
| synth_practice3 | diagonal | synthetic | 25 of 27 | 0 | 25 | no |
| synth_vert1 | vertical | synthetic | 23 of 23 | 0 | 23 | yes |
