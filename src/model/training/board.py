"""The board seen from above, as the model reads it. The geometry is that of src/model/geometry.js."""
import json
import cv2
import numpy as np

CELL, MARGIN = 24, 2  # px per square; squares around the board, where tall pieces lean
SIZE = (8 + 2 * MARGIN) * CELL


def homography(corners):
    src = np.float32([[0, 0], [8, 0], [8, 8], [0, 8]])
    return cv2.getPerspectiveTransform(src, np.float32(corners)).astype(np.float64)


def camera(corners, w, h):
    """Returns project(points Nx3) -> Nx2, as camera() in geometry.js."""
    H = homography(corners)
    L, c = max(w, h), np.array([w / 2, h / 2])
    m = np.vstack([(H[:2] - c[:, None] * H[2]) / L, H[2]])
    m /= np.linalg.norm(m[:2, :2])
    h1, h2 = m[:, 0], m[:, 1]
    a = np.array([h1[:2] @ h2[:2], h1[:2] @ h1[:2] - h2[:2] @ h2[:2]])
    b = np.array([h1[2] * h2[2], h1[2] ** 2 - h2[2] ** 2])
    k = 0.002
    f = 1 / np.sqrt(np.clip((k - a @ b) / (a @ a + k), 0.3, 2.8))
    m[:2] /= f
    m /= np.sqrt(np.linalg.norm(m[:, 0]) * np.linalg.norm(m[:, 1]))
    r3, t = np.cross(m[:, 0], m[:, 1]), m[:, 2]
    if -r3 @ t < 0:
        r3 = -r3

    def project(p):
        q = p @ np.stack([m[:, 0], m[:, 1], r3]) + t
        return q[:, :2] / q[:, 2:] * f * L + c
    return project


def lean(corners, w, h):
    """2x12x12: where the top of a stick one square tall is seen, in squares, from the centre of each square."""
    n = 8 + 2 * MARGIN
    y, x = np.mgrid[0:n, 0:n] - MARGIN + 0.5
    ground = np.stack([x.ravel(), y.ravel()], 1)
    top = camera(corners, w, h)(np.column_stack([ground, np.ones(n * n)]))
    back = cv2.perspectiveTransform(top[None], np.linalg.inv(homography(corners)))[0]
    return np.clip(back - ground, -3, 3).T.reshape(2, n, n).astype(np.float32)


def warp(img, corners):
    to_board = np.array([[CELL, 0, MARGIN * CELL], [0, CELL, MARGIN * CELL], [0, 0, 1.0]])
    return cv2.warpPerspective(img, to_board @ np.linalg.inv(homography(corners)), (SIZE, SIZE), flags=cv2.INTER_AREA)


def follow(img, corners, reach=8, least=0.05, most=0.35):
    """The corners in this picture, from those of the picture before: a board that slides or turns on the table.

    It looks where the lines between light and dark squares are now. They belong to the board, so errors do not add up.
    Without enough lines that agree (hands, pieces, blur), or if no corner moved `least` squares, the corners stay."""
    pic = warp(img, np.asarray(corners) - 0.5).astype(np.float32)  # in corners pixel i covers i to i + 1; in OpenCV i is its middle
    y, x = np.mgrid[0:SIZE, 0:SIZE]
    row, col = y // CELL - MARGIN, x // CELL - MARGIN
    inside = (row >= 0) & (row < 8) & (col >= 0) & (col < 8) & (abs(y % CELL - CELL / 2) < 7) & (abs(x % CELL - CELL / 2) < 7)
    light, dark = (np.median(pic[inside & ((row + col) % 2 == k)], 0) for k in (0, 1))
    apart = light - dark
    if apart @ apart < 20 ** 2:
        return corners
    v = (pic - dark) @ apart / (apart @ apart)  # 1 on a light square, 0 on a dark one
    found = []  # x, y of a line in squares from the centre, across (0: moves in x, 1: in y), how far it is from its place
    for axis, a in ((0, v), (1, v.T)):
        for line in range(1, 8):
            at = (line + MARGIN) * CELL
            for n in range(8):
                k = (n + MARGIN) * CELL
                strip = a[k + 3:k + CELL - 3, at - reach:at + reach + 1]
                if (line + n) % 2 == 0:  # dark before the line
                    strip = 1 - strip
                one, two = strip[:, :2].mean(1), strip[:, -2:].mean(1)
                ok = (abs(one - 1) < 0.3) & (abs(two) < 0.3)
                if ok.sum() < 6:
                    continue
                away = ((strip[ok] - two[ok, None]) / (one - two)[ok, None]).sum(1) - reach - 0.5  # the line itself is in the middle of a pixel
                along, across = n - 3.5, line - 4
                found.append((across, along, axis, np.median(away) / CELL) if axis == 0 else (along, across, axis, np.median(away) / CELL))
    if len(found) < 30:
        return corners
    f = np.array(found)
    A = np.where(f[:, 2:3] == 0, np.stack([np.ones(len(f)), 0 * f[:, 0], -f[:, 1]], 1), np.stack([0 * f[:, 0], np.ones(len(f)), f[:, 0]], 1))
    weight, move = np.ones(len(f)), None
    for _ in range(10):
        m = A * weight[:, None]
        move = np.linalg.solve(m.T @ A + 1e-6 * np.eye(3), m.T @ f[:, 3])
        off = abs(f[:, 3] - A @ move)
        weight = 1 / (1 + (off / 0.02) ** 2) ** 2
    good = off < 0.05
    if min((good & (f[:, 2] == k)).sum() for k in (0, 1)) < 10 or good.sum() < 30 or good.mean() < 0.7 or abs(move).max() > most:
        return corners
    dx, dy, turn = move
    c, s = np.cos(turn), np.sin(turn)
    old = np.array([[-4, -4], [4, -4], [4, 4], [-4, 4]])
    square = old @ np.array([[c, s], [-s, c]]) + [dx, dy]
    if np.linalg.norm(square - old, axis=1).max() < least:
        return corners
    return cv2.perspectiveTransform(square[None] + 4, homography(corners))[0]


def rows(path):
    with open(path) as f:
        return [json.loads(line) for line in f if line.strip()]


if __name__ == '__main__':  # self-check
    top, tilted = [[200, 100], [400, 100], [400, 300], [200, 300]], [[250, 80], [390, 80], [500, 320], [140, 320]]
    img = np.zeros((360, 640, 3), np.uint8)
    img[100:125, 200:225] = 255  # a8
    out = warp(img, top)
    assert out[2 * CELL + 12, 2 * CELL + 12, 0] > 200 and out[2 * CELL + 12, 3 * CELL + 12, 0] < 50
    assert abs(lean(top, 640, 400)[:, 5:7, 5:7]).max() < 0.1  # below the camera nothing leans
    assert lean(tilted, 640, 360)[1, 5, 5] < -0.2  # far side up: pieces lean away from the camera
    y, x = np.mgrid[0:800, 0:800] // 100
    flat = np.repeat(np.where((x + y) % 2, 70, 200).astype(np.uint8)[:, :, None], 3, 2)

    def table(corners):
        big = cv2.warpPerspective(flat, homography(np.asarray(corners) - 0.5) @ np.diag([1 / 100, 1 / 100, 1]), (640, 360), flags=cv2.INTER_AREA, borderValue=(120, 120, 120))
        return cv2.GaussianBlur(big, (3, 3), 0)
    c, s = np.cos(0.01), np.sin(0.01)
    square = np.float64([[-4, -4], [4, -4], [4, 4], [-4, 4]])
    slid = cv2.perspectiveTransform((square @ [[c, s], [-s, c]] + [4.15, 3.9])[None], homography(tilted))[0]
    assert abs(follow(table(slid), tilted) - slid).max() < 1  # it slid and turned
    assert follow(table(tilted), tilted) is tilted  # it did not move
    hand = table(slid)
    hand[60:330, 220:480] = (90, 120, 180)
    assert follow(hand, tilted) is tilted  # too little of it is seen
    print('board ok')
