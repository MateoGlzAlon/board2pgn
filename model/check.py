"""Self-check of the turns: the lean has to follow the picture."""
import torch
from train import turn

for _ in range(40):
    # A stick on square (2, 5) that leans one square to the right
    x = torch.zeros(1, 1, 12, 12)
    x[0, 0, 4, 7] = 1  # foot, with the margin of 2
    x[0, 0, 4, 8] = 2  # top
    ln = torch.zeros(1, 2, 12, 12)
    ln[:, 0] = 1
    sq = torch.zeros(1, 8, 8)
    sq[0, 2, 5] = 1
    a, l, s, _ = turn(x, ln, sq, sq)
    foot, top = (a[0, 0] == 1).nonzero()[0], (a[0, 0] == 2).nonzero()[0]
    assert (top - foot).tolist() == [l[0, 1, 0, 0], l[0, 0, 0, 0]], (top - foot, l[0, :, 0, 0])
    assert ((s[0] == 1).nonzero()[0] + 2).tolist() == foot.tolist()
print('turns ok')
