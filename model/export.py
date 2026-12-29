"""python export.py <run>: writes runs/<run>/squares.onnx, that the browser runs, and checks that it answers the same."""
import os
import sys
import time
import numpy as np
import onnxruntime
import torch
from net import Net

run = f'/data/runs/{sys.argv[1]}/'
net = Net()
net.load_state_dict(torch.load(run + 'last.pt', map_location='cpu')['net'])
net.eval()
x, lean = torch.rand(1, 3, 288, 288), torch.rand(1, 2, 12, 12)
torch.onnx.export(net, (x, lean), run + 'squares.onnx', input_names=['board', 'lean'], output_names=['squares'], dynamo=False)
session = onnxruntime.InferenceSession(run + 'squares.onnx')
feed = {'board': x.numpy(), 'lean': lean.numpy()}
t = time.time()
for _ in range(10):
    out = session.run(None, feed)[0]
with torch.no_grad():
    assert np.abs(out - net(x, lean).numpy()).max() < 1e-3
print(f'squares.onnx: {os.path.getsize(run + "squares.onnx") / 1e6:.1f} MB, {(time.time() - t) * 100:.0f} ms a picture, same answers')
