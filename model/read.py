"""read.py <video> <corners> [start] [end]: writes the game of a video as PGN.
corners: x,y of the outer corners of a8, h8, h1 and a1 in pixels of the video, such as 292,115,962,118,1062,604,232,600
start, end: seconds. The board must show the initial position at the start."""
import json
import os
import subprocess
import sys
import cv2
import numpy as np
import onnxruntime
from board import follow, lean, warp

RATE = 4  # pictures per second

if len(sys.argv) < 3:
    sys.exit(__doc__)
corners = np.array([float(v) for v in sys.argv[2].split(',')])
if corners.size != 8:
    sys.exit('corners: 8 numbers are needed, x and y of a8, h8, h1 and a1')
start, end = float((sys.argv[3:] or ['0'])[0]), float((sys.argv[4:] or ['inf'])[0])
video = cv2.VideoCapture(sys.argv[1])
if not video.isOpened():
    sys.exit(f'cannot open {sys.argv[1]}')
options = onnxruntime.SessionOptions()
options.intra_op_num_threads = int(os.environ.get('CPUS', 2))
model = onnxruntime.InferenceSession(os.environ.get('MODEL', '/model/squares.onnx'), options)
pgn = subprocess.Popen(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'pgn.mjs')], stdin=subprocess.PIPE, text=True)
video.set(cv2.CAP_PROP_POS_MSEC, start * 1000)
due, tilt, last = start, None, -1
START = np.repeat([2, 0, 1], [16, 32, 16])  # black, empty, white, from a8 to h1
seen, pictures = 0, 0
while video.grab():
    t = video.get(cv2.CAP_PROP_POS_MSEC) / 1000
    if t > end:
        break
    if t < due:
        continue
    due = max(due + 1 / RATE, t)
    ok, img = video.retrieve()
    if not ok:
        continue
    h, w = img.shape[:2]
    k = min(1, 640 / w)
    if tilt is None:
        points = corners.reshape(4, 2) * k
        tilt = lean(points, round(w * k), round(h * k))[None]
    img = cv2.resize(img, (round(w * k), round(h * k)), interpolation=cv2.INTER_AREA)[:, :, ::-1]
    moved = follow(img, points)
    if moved is not points:
        points, tilt = moved, lean(moved, img.shape[1], img.shape[0])[None]
    y = model.run(None, {'board': warp(img, points).transpose(2, 0, 1)[None].astype(np.float32) / 255, 'lean': tilt})[0][0].astype(np.float64)
    p = np.exp(y[:3] - y[:3].max(0))
    p = (p / p.sum(0)).transpose(1, 2, 0).reshape(64, 3)
    pictures += 1
    seen = max(seen, (p.argmax(1) == START).sum())
    if pictures == 10 * RATE and seen < 56:
        pgn.kill()
        print(f'the initial position is not on the board in the first 10 seconds ({seen} of 64 squares): check the corners and the start', file=sys.stderr)
        os._exit(1)
    pgn.stdin.write(json.dumps({'t': round(t, 2), 'p': p.round(5).tolist(), 'cov': (1 / (1 + np.exp(-y[3]))).round(4).ravel().tolist()}) + '\n')
    if int(t) // 30 > last:
        last = int(t) // 30
        print(f'second {t:.0f}', file=sys.stderr)
pgn.stdin.close()
sys.exit(pgn.wait())
