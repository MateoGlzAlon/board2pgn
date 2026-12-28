"""python predict.py <run> <set.jsonl> <out.jsonl> [contrast] [light]. One line for each picture: {img, p: 64x3, cov: 64}"""
import json
import sys
import cv2
import numpy as np
import torch
from board import lean, rows, warp
from net import Net

run, src, out = sys.argv[1:4]
contrast, light = (float(v) for v in (sys.argv[4:6] + ['1', '1'])[:2])
net = Net()
net.load_state_dict(torch.load(f'/data/runs/{run}/last.pt', map_location='cpu')['net'])
net.eval()
data = rows('/data/' + src)
with open('/data/' + out, 'w') as f, torch.no_grad():
    for i in range(0, len(data), 32):
        some = data[i:i + 32]
        pics = [np.clip((cv2.imread('/data/' + d['img'])[:, :, ::-1].astype(np.float32) * light - 128) * contrast + 128, 0, 255).astype(np.uint8) for d in some]
        x = torch.from_numpy(np.stack([warp(p, d['corners']) for p, d in zip(pics, some)])).permute(0, 3, 1, 2) / 255
        y = net(x, torch.from_numpy(np.stack([lean(d['corners'], d['w'], d['h']) for d in some])))
        p, c = y[:, :3].softmax(1).permute(0, 2, 3, 1).reshape(-1, 64, 3), y[:, 3].sigmoid().reshape(-1, 64)
        for d, a, b in zip(some, p.tolist(), c.tolist()):
            f.write(json.dumps({'img': d['img'], 'p': [[round(v, 5) for v in s] for s in a], 'cov': [round(v, 4) for v in b]}) + '\n')
