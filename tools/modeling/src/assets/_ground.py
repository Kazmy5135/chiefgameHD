"""泥底的高低：泥底、铺石、碎石堆共用一套高度。世界坐标 X、Z，返回世界 Y；水面是 0，深处 -0.8。
哪里高哪里低照效果图 05 的机位反推，水下路底下照场景里的 Walkable。"""
import functools

import numpy as np
from scipy import ndimage

from . import _soft as soft

DEEP = -0.8
# 露头的泥丘和碎石堆：x、z、半径、露出水面多高、转几度、石头撒得多密
MOUNDS = [(16.0, 6.2, 1.9, 0.42, 20, 1.3), (19.6, -8.4, 1.8, 0.10, 100, 0.5), (22.2, -11.2, 2.3, 0.28, 200, 1.2), (23.8, -26.8, 2.2, 0.24, 310, 0.8), (26.5, -9.0, 1.5, 0.04, 60, 0.5),
          (47.0, 18.8, 2.4, 0.22, 10, 0.25), (49.0, 21.2, 2.0, 0.16, 150, 0.25), (61.3, -56.8, 3.0, 0.45, 80, 0.2), (-61.4, -29.1, 3.4, 0.30, 230, 0.15), (-64.0, -63.4, 3.0, 0.10, 40, 0.1), (45.3, -69.4, 2.6, 0.10, 120, 0.1), (-55.0, -7.4, 2.6, 0.02, 270, 0.1)]
# 垫高的水下浅地：中心 x、z、半宽、半长、面高
SHELVES = [(-18, -52, 11.5, 7.5, -0.30), (-20, -62, 9, 5.5, -0.30), (0, -61.5, 9, 6, -0.30), (12.5, 6.5, 6.5, 8.5, -0.50), (14, 21, 3, 3.5, -0.52), (25.4, -21.6, 5, 4.5, -0.40), (21.8, -9.2, 5, 5.5, -0.34), (47.5, 20, 4, 4.5, -0.40)]
# 左下角的泥岸：岸线（x、z），往 +Z 一侧是岸
SHORE = np.array([(-30, 56), (-22, 48), (-16, 42.5), (-11, 38), (-6, 35), (-1, 33.4), (4, 33.2), (9, 34), (14, 36), (20, 39.5), (27, 46), (34, 56)], float)
RUT = ((6.4, 32.1), (4.2, 40.5))                                # 泥岸上一条拖出来的沟，从水边往外


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def waves(x, z, size, seed, n=3):
    """几层转了向的正弦叠起来的起伏，大约 -1..1；size 是最大一层的波长。"""
    out = 0; rng = np.random.default_rng(seed)
    for k in range(n):
        f = 2 * np.pi / size * 1.9 ** k; a, p, q, w = rng.uniform(0, 6.28, 4); u, v = x * np.cos(a) - z * np.sin(a), x * np.sin(a) + z * np.cos(a)
        out = out + 0.55 ** k * np.sin(f * u + p + 0.8 * np.sin(0.7 * f * v + w)) * np.sin(0.83 * f * v + q)
    return out / 1.6


def rough(x, z, size, seed, n=4):
    """没有方向的碎起伏，大约 -0.6..0.6；size 是最大一层的尺寸。waves 叠多了会排成斜条，细的一律用这个。"""
    x, z = np.asarray(x, float), np.asarray(z, float); return soft.fbm(np.stack([x.ravel() / size, np.full(x.size, 0.37), z.ravel() / size], 1), n, seed).reshape(x.shape)


def cells(x, z, size, seed):
    """碎格子：每点到最近两个格心的距离差（0 就在裂缝上，米），和它那一格的随机数 0..1。"""
    x, z = np.asarray(x, float) / size, np.asarray(z, float) / size; i, j = np.floor(x), np.floor(z)
    h = lambda a, b, k: np.modf(np.abs(np.sin(a * 127.1 + b * 311.7 + k * 74.7 + seed) * 43758.5453))[0]
    near = np.full(x.shape, 9.0); far = near.copy(); tag = np.zeros(x.shape)
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            d = np.hypot(i + a + h(i + a, j + b, 1) - x, j + b + h(i + a, j + b, 2) - z); hit = d < near
            far = np.where(hit, near, np.minimum(far, d)); tag = np.where(hit, h(i + a, j + b, 3), tag); near = np.where(hit, d, near)
    return (far - near) * size, tag


def dry(x, z):
    """哪里结了硬壳、碎得厉害，0..1：一条条带子，照 05 泥岸上的分布。"""
    return step(-0.04, 0.16, rough(x, z, 4.5, 21, 3))


def crust(x, z):
    """龟裂的硬壳：大块套小块，每块高低歪一点，缝往下掉。只给高模和碎块的摆放用。"""
    g1, t1 = cells(x + 0.30 * rough(x, z, 0.7, 22), z + 0.30 * rough(x, z, 0.7, 23), 0.85, 1.0); g2, t2 = cells(x, z, 0.34, 5.0)
    return dry(x, z) * (0.090 * (t1 - 0.4) + 0.035 * (t2 - 0.5) - 0.080 * (1 - step(0, 0.09, g1)) - 0.025 * (1 - step(0, 0.05, g2)))


def pits(x, z):
    """脚窝和水泡破了留下的小坑。"""
    g, t = cells(x, z, 1.15, 9.0); return -0.055 * step(0.55, 0.75, t) * step(0.15, 0.5, g)


def shoal(x, z):
    """岸线外的浅滩和岸的大致走向。0 的等高线就是泥岸的外轮廓，只拿它定轮廓；上岸后的高低在 bank 里。"""
    d = z - np.interp(x, SHORE[:, 0], SHORE[:, 1]) + 2.2 * waves(x, z, 11, 5); on = step(-3, 2, d)
    y = DEEP + 0.70 * step(-8.5, 0.5, d) + 0.36 * step(-1, 8, d) + on * (0.15 * waves(x, z, 6.5, 6) + 0.30 * rough(x, z, 2.4, 7, 2) + 0.05 * dry(x, z)); side = rut(x, z)
    return y - on * 0.21 * (np.exp(-((np.abs(side) - 0.55) / 0.30) ** 2) - 0.45 * np.exp(-((np.abs(side) - 1.25) / 0.35) ** 2))


def rut(x, z):
    """离拖沟中线多远，带正负。"""
    (ax, az), (bx, bz) = RUT; ux, uz = (np.array(RUT[1]) - RUT[0]) / np.hypot(bx - ax, bz - az); return (x - ax) * uz - (z - az) * ux + 0.5 * waves(x, z, 8, 11)


@functools.cache
def inland():
    """离岸线多远的格子，岸里为正，米。岸里的水洼填平，岸外的小岛不要。"""
    x, z = np.arange(-60, 64, 0.1), np.arange(20, 70, 0.1); X, Z = np.meshgrid(x, z); wet = shoal(X, Z) <= 0
    biggest = lambda m: (lambda L: L == 1 + np.argmax(np.bincount(L.ravel())[1:]))(ndimage.label(m)[0])
    land = ~biggest(~biggest(~wet)); d = ndimage.distance_transform_edt(land) - ndimage.distance_transform_edt(~land); return ndimage.gaussian_filter(0.1 * d, 1.5)


def bank(x, z):
    """泥岸：连成一片的平泥地，比水面高 8 到 15 厘米，两三米一个缓包，外圈缓缓入水；正中一条拖出来的浅沟。"""
    x, z = np.asarray(x, float), np.asarray(z, float); d = ndimage.map_coordinates(inland(), [(z - 20) / 0.1, (x + 60) / 0.1], order=1, mode="nearest"); side = np.abs(rut(x, z))
    top = 0.115 + 0.040 * waves(x, z, 5.5, 6, 2) - 0.045 * np.exp(-((side - 0.55) / 0.30) ** 2) + 0.025 * np.exp(-((side - 1.25) / 0.35) ** 2)
    return np.where(d > 0, top * (1 - np.exp(-np.maximum(d, 0) / 0.9)), np.minimum(shoal(x, z), 0.12 * np.clip(d, -2, 0)))


def height(x, z):
    y = DEEP + 0.11 * waves(x, z, 17, 1) + 0.05 * waves(x, z, 6, 2)
    for cx, cz, w, h, top in SHELVES:
        m = 1 - step(0.75, 1.45, np.hypot(np.abs((x - cx) / w) ** 1.6, np.abs((z - cz) / h) ** 1.6) + 0.12 * waves(x, z, 5, 3)); y = np.maximum(y, y + (top + 0.04 * waves(x, z, 4, 4) - y) * m)
    return np.maximum(y, bank(x, z))
