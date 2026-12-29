import torch
from torch import nn


def block(i, o, stride=1):
    return nn.Sequential(nn.Conv2d(i, o, 3, stride, 1, bias=False), nn.BatchNorm2d(o), nn.ReLU(inplace=True))


class Net(nn.Module):
    """Board of 288x288 (RGB 0..1) and lean of 12x12 -> 4x8x8: empty, white, black (logits) and covered (logit)."""

    def __init__(self):
        super().__init__()
        self.body = nn.Sequential(block(3, 24, 2), block(24, 32), block(32, 48, 2), block(48, 48), block(48, 96, 2), block(96, 96), block(96, 96), block(96, 128, 3))
        self.mix = nn.Sequential(block(130, 128), block(128, 128))
        self.head = nn.Sequential(nn.Conv2d(256, 128, 1), nn.ReLU(inplace=True), nn.Conv2d(128, 4, 1))

    def forward(self, x, lean):
        x = (x - x.mean((2, 3), keepdim=True)) / (x.std((1, 2, 3), keepdim=True) + 0.05)
        x = self.mix(torch.cat([self.body(x), lean], 1))
        whole = x.mean((2, 3), keepdim=True).expand_as(x)  # what is white and black on this board
        return self.head(torch.cat([x, whole], 1))[:, :, 2:10, 2:10]
