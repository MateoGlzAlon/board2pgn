"""python train.py <run> <set.jsonl,...> <val.jsonl,...> [epochs]. Goes on from the last epoch if it was stopped."""
import hashlib
import json
import os
import sys
import time
import cv2
import numpy as np
import torch
from torch.nn import functional as F
from board import SIZE, lean, rows, warp
from net import Net

DATA = os.environ.get('DATA', '/data') + '/'
GPU = 'cuda' if torch.cuda.is_available() else 'cpu'  # none in Docker on a Mac; Google Colab has one


def load(path):
    """Boards seen from above, kept on disk: warping takes longer than training on them."""
    data = rows(DATA + path)
    size = os.path.getsize(DATA + path)
    base = f'{DATA}cache/{hashlib.md5(f"{path}{size}".encode()).hexdigest()[:10]}'
    if not os.path.exists(base + '.npz'):
        os.makedirs(DATA + 'cache', exist_ok=True)
        pics = np.lib.format.open_memmap(base + '.npy', 'w+', np.uint8, (len(data), SIZE, SIZE, 3))
        for i, d in enumerate(data):
            if i % 2000 == 0:
                print(f'{path}: preparing {i} of {len(data)}')
            pics[i] = warp(cv2.imread(DATA + d['img'])[:, :, ::-1], d['corners'])
        pics.flush()
        np.savez(base + '.npz', lean=np.stack([lean(d['corners'], d['w'], d['h']) for d in data]),
                 sq=np.array([['.wb?'.index(c) for c in d['sq']] for d in data], np.int64).reshape(-1, 8, 8),
                 cov=np.array([['01?'.index(c) for c in d['cov']] for d in data], np.int64).reshape(-1, 8, 8))
    rest = np.load(base + '.npz')
    return np.load(base + '.npy', mmap_mode='r'), rest['lean'], rest['sq'], rest['cov']


def turn(x, ln, sq, cov):
    """One of the 8 ways to turn or mirror the board: no side of it means anything."""
    k = int(torch.randint(4, ()))
    x, ln, sq, cov = (torch.rot90(v, k, (-2, -1)) for v in (x, ln, sq, cov))
    for _ in range(k):  # a quarter turn sends (x, y) to (y, -x)
        ln = torch.stack([ln[:, 1], -ln[:, 0]], 1)
    if torch.rand(()) < 0.5:
        x, ln, sq, cov = (v.flip(-1) for v in (x, ln, sq, cov))
        ln = torch.stack([-ln[:, 0], ln[:, 1]], 1)
    return x, ln, sq, cov


def worse(x):
    """Another light, camera and compression, and corners that are a little off."""
    n = len(x)
    r = lambda a, b, *s: torch.rand(n, *(s or (1, 1, 1)), device=x.device) * (b - a) + a
    move = torch.zeros(n, 2, 3, device=x.device)
    move[:, 0, 0], move[:, 1, 1] = r(0.97, 1.03, 1)[:, 0], r(0.97, 1.03, 1)[:, 0]
    move[:, 0, 1], move[:, 1, 0] = r(-0.02, 0.02, 1)[:, 0], r(-0.02, 0.02, 1)[:, 0]
    move[:, :, 2] = r(-0.025, 0.025, 2)
    x = F.grid_sample(x, F.affine_grid(move, x.shape, align_corners=False), align_corners=False, padding_mode='border')
    if torch.rand(()) < 0.5:
        s = int(torch.randint(120, 260, ()))
        x = F.interpolate(F.interpolate(x, size=(s, s), mode='area'), size=x.shape[-2:], mode='bilinear', align_corners=False)
    x = x.clamp(1e-3, 1) ** r(0.6, 1.6)
    x = ((x - 0.5) * r(0.6, 1.5) + 0.5 + r(-0.2, 0.2)) * r(0.85, 1.15, 3, 1, 1)
    grey = x.mean(1, keepdim=True)
    x = grey + (x - grey) * r(0.3, 1.6)
    return (x + torch.randn_like(x) * r(0, 0.05)).clamp(0, 1)


def score(net, parts):
    net.eval()
    out = {}
    with torch.no_grad():
        for name, (pics, ln, sq, cov) in parts.items():
            hit, seen, tp = np.zeros(3), np.zeros(3), np.zeros(3)
            for i in range(0, len(pics), 64):
                y = net(torch.from_numpy(np.array(pics[i:i + 64])).to(GPU).permute(0, 3, 1, 2) / 255, torch.from_numpy(ln[i:i + 64]).to(GPU)).cpu().numpy()
                s, c = sq[i:i + 64], cov[i:i + 64]
                for k in range(3):
                    m = (s == k) & (c != 1)
                    seen[k] += m.sum()
                    hit[k] += (m & (y[:, :3].argmax(1) == k)).sum()
                on = y[:, 3] > 0
                tp += [(on & (c == 1)).sum(), (c == 1).sum(), (on & (c == 0)).sum()]
            out[name] = dict(zip(['empty', 'white', 'black'], np.round(hit / np.maximum(seen, 1), 4).tolist()), covered=round(tp[0] / max(tp[1], 1), 3), false_covered=int(tp[2]), boards=len(pics))
    net.train()
    return out


def main():
    run, train, val = sys.argv[1:4]
    epochs, B = int(sys.argv[4]) if len(sys.argv) > 4 else 20, 32
    sets = [load(p) for p in train.split(',')]
    vals = {p: load(p) for p in val.split(',')}
    where = np.array([(s, i) for s, one in enumerate(sets) for i in range(len(one[0]))])
    steps = len(where) // B
    net = Net().to(GPU)
    opt = torch.optim.AdamW(net.parameters(), 2e-3, weight_decay=0.02)
    plan = torch.optim.lr_scheduler.OneCycleLR(opt, 2e-3, total_steps=steps * epochs + 1)
    os.makedirs(f'{DATA}runs/{run}', exist_ok=True)
    last, start = f'{DATA}runs/{run}/last.pt', 0
    if os.path.exists(last):
        was = torch.load(last, map_location=GPU)
        net.load_state_dict(was['net']), opt.load_state_dict(was['opt']), plan.load_state_dict(was['plan'])
        start = was['epoch']
    print(f'{len(where)} boards, {sum(p.numel() for p in net.parameters())} weights, on {GPU}, from epoch {start}')
    for epoch in range(start, epochs):
        t, total = time.time(), 0
        order = where[np.random.default_rng(epoch).permutation(len(where))]
        for i in range(steps):
            pick = order[i * B:i * B + B]
            x, ln, sq, cov = (torch.from_numpy(np.stack([sets[s][k][j] for s, j in pick])).to(GPU) for k in range(4))
            x, ln, sq, cov = turn(x.permute(0, 3, 1, 2).float() / 255, ln, sq, cov)
            y = net(worse(x), ln)
            # Hidden squares count too: there the answer has to be "I cannot tell"
            loss = F.cross_entropy(y[:, :3], sq, ignore_index=3)
            known = cov < 2
            if known.any():
                loss = loss + 0.3 * F.binary_cross_entropy_with_logits(y[:, 3][known], cov[known].float())
            opt.zero_grad()
            loss.backward()
            opt.step()
            plan.step()
            total += loss.item()
            if i == 20:
                print(f'{21 * B / (time.time() - t):.0f} boards/s')
        torch.save({'net': net.state_dict(), 'opt': opt.state_dict(), 'plan': plan.state_dict(), 'epoch': epoch + 1}, last + '.part')
        os.replace(last + '.part', last)
        print(json.dumps({'epoch': epoch + 1, 'loss': round(total / max(steps, 1), 4), 's': round(time.time() - t), **score(net, vals)}))


if __name__ == '__main__':
    main()
