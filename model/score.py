"""python score.py <run> <set.jsonl,...>: how many squares it reads right in each set."""
import json
import sys
import torch
from net import Net
from train import DATA, GPU, load, score

net = Net().to(GPU)
net.load_state_dict(torch.load(f'{DATA}runs/{sys.argv[1]}/last.pt', map_location=GPU)['net'])
for path in sys.argv[2].split(','):
    print(json.dumps(score(net, {path: load(path)})))
