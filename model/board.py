"""The board seen from above, as the model reads it. The geometry is that of src/geometry.js."""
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
    print('board ok')
