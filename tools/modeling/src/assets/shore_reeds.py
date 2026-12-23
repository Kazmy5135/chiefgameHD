"""效果图 05 左下岸边的水草：几丛高的（一米上下），几片矮的。叶子都是单层面片，一片一片摆，每丛一件。世界坐标，根踩在泥岸的高度上。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R, S, T

from . import _ground as ground

# x、z 照 05 的机位反推；半径、叶子多长、几片
TALL = [(-10.6, 36.7, 0.42, 1.25, 34), (-7.9, 32.8, 0.34, 1.10, 26), (-9.6, 38.4, 0.30, 0.95, 20), (13.8, 31.2, 0.44, 1.20, 34), (15.6, 32.0, 0.26, 0.85, 18), (13.2, 33.5, 0.28, 0.90, 18), (17.6, 33.0, 0.26, 0.85, 18), (16.4, 34.6, 0.34, 0.90, 24)]
SHORT = [(-4.6, 38.4, 1.00, 0.42, 110), (7.6, 38.6, 0.80, 0.40, 80), (10.3, 38.0, 0.85, 0.55, 100), (-12.4, 39.6, 0.55, 0.40, 50)]
VIEW = dict(at=(3, 0, 36), dist=30, h=9, fov=40, r=16, ground=False)


def prepare(parts):
    """叶子只留朝上（弯的内侧反面）那一层：Sculta 的片有厚度，材质本身是双面的。"""
    for part in parts.values():
        for q in ("lo", "hi"):
            f, i, prims, L = part[q]; out = []
            for m, V, F, uv in prims:
                t = (V @ L[:3, :3].T)[F]; n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-20); out.append((m, V, F[n @ (0, 0.707, -0.707) > 0.25], uv))
            part[q] = (f, i, out, L)


def along(V):
    """每个顶点在叶子上的位置，根 0 到尖 1。叶子一排排往前往上走，y + z 一路变大，先按它分出排，再沿排心量弧长。"""
    s = V[:, 1] + V[:, 2]; order = np.argsort(s); row = np.empty(len(V), int); row[order] = np.cumsum(np.r_[0, np.diff(s[order]) > 0.08])
    mid = np.stack([np.bincount(row, V[:, i]) for i in (1, 2)], 1) / np.bincount(row)[:, None]; d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(mid, axis=0), axis=1))]
    return (d / max(d[-1], 1e-6))[row]


def tint(q, own):
    """草叶材质只读顶点色：G 遮蔽（丛心和根部暗），B 根到尖，A 每片叶子一个随机数。q 是离丛心多远，0..1。"""
    def f(V):
        t = along(V); return np.stack([np.full(len(V), 0.5), 1 - (0.65 - 0.30 * q) * (1 - t) ** 1.5, t, np.full(len(V), own)], 1)
    return f


def clump(piece, r, length, n, kinds, rng):
    """一丛：越靠外越往外倒、越短；转角按黄金角散开，不会挤成一排。"""
    for i in range(n := round(1.6 * n)):
        q = np.sqrt((i + 0.5) / n); a = i * 137.508 + rng.uniform(-25, 25); tilt = 4 + 24 * q + rng.uniform(-6, 6); long = length * (1.05 - 0.35 * q) * rng.uniform(0.70, 1.10)
        M = R("y", a) @ T(0, -0.05, 0.75 * r * q) @ R("x", tilt) @ R("y", rng.uniform(-35, 35)) @ S(long * rng.uniform(0.72, 1.0), long, long)
        yield Place(f"{kinds[int(rng.integers(len(kinds)))]}", M, piece, group="reed", grain=(0, 1, 0), color=tint(q, rng.uniform()), lod_max=9 if i % 3 == 0 else 1 if i % 3 == 1 else 0)


def make():
    rng = np.random.default_rng(505); pl = []; layout = {}
    for name, spots, kinds in (("tall", TALL, ["tall_a", "tall_b", "tall_c", "tall_c", "tall_d"]), ("short", SHORT, ["short_a", "short_b"])):
        for i, (x, z, r, length, n) in enumerate(spots):
            piece = f"{name}_{i + 1}"; y = float(ground.height(np.array([x]), np.array([z]))[0]); layout[piece] = [T(x, y, z)]; pl += clump(piece, r, length, n, kinds, rng)
    return Asset("shore_reeds", [], pl, prepare=prepare, layout=layout, res=512, cage=0.01, micro=0.01, lods=(0.8, 0.6, 0.45), lod_err=(0.01, 0.03, 0.08))


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); return {"最高的叶尖": (P[:, 1].max(), 1.15, 0.45), "最左": (P[:, 0].min(), -13.2, 0.6), "最右": (P[:, 0].max(), 18.2, 0.6)}
