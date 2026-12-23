"""效果图 05 左下岸边的水草：几丛高的（两米上下），几片矮的。叶子都是单层面片，一片一片摆，每丛一件。世界坐标，根踩在泥岸的高度上。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R, S, T

from . import _ground as ground

# x、z、丛的半径、叶子多长、几片。根的位置和高度是把 05 图上的像素按机位反算出来的
TALL = [(-7.3, 33.6, 0.40, 1.9, 34), (-9.8, 38.1, 0.55, 2.4, 52), (-8.5, 37.6, 0.35, 1.8, 30), (-1.9, 35.5, 0.60, 2.5, 60), (-1.4, 33.5, 0.45, 2.1, 40), (11.5, 36.3, 0.55, 2.0, 50), (14.1, 32.5, 0.60, 2.4, 60), (14.9, 31.4, 0.35, 1.6, 30), (16.5, 33.0, 0.40, 1.5, 34), (16.8, 31.7, 0.30, 1.4, 26)]
SHORT = [(1.4, 37.6, 1.05, 1.05, 130), (0.6, 38.9, 0.70, 0.85, 70), (9.3, 35.9, 0.90, 0.90, 110), (10.6, 37.4, 0.80, 1.00, 90)]
VIEW = dict(at=(3, 0, 36), dist=30, h=9, fov=40, r=16, ground=False)


def prepare(parts):
    """叶子只留朝上（弯的内侧反面）那一层：Sculta 的片有厚度，材质本身是双面的。片的侧边和两头也不要。展开重做成一整条，U 从根到尖不断开。"""
    for part in parts.values():
        for q in ("lo", "hi"):
            f, i, prims, L = part[q]; out = []
            for m, V, F, uv in prims:
                t = (V @ L[:3, :3].T)[F]; n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-20); far = np.ptp(lay_flat(V @ L[:3, :3].T)[0][F], axis=1) > 0.01; F = F[(n @ (0, 0.707, -0.707) > 0.25) & (np.abs(n[:, 0]) < 0.7) & far]; used, k = np.unique(F, return_inverse=True); V, F = V[used], k.reshape(-1, 3); P = V @ L[:3, :3].T + L[:3, 3]
                out.append((m, V, F, np.stack(lay_flat(P), 1).astype("f4") if q == "lo" else None))
            part[q] = (f, i, out, L)


def lay_flat(V):
    """把一片叶子摊平：每个顶点离根多远（米，按长 1 的料算）、离中线多远。叶子一排排往前往上走，y + z 一路变大，先按它分出排，再沿排心量弧长。"""
    s = V[:, 1] + V[:, 2]; order = np.argsort(s); row = np.empty(len(V), int); row[order] = np.cumsum(np.r_[0, np.diff(s[order]) > 0.08])
    mid = np.stack([np.bincount(row, V[:, i]) for i in range(3)], 1) / np.bincount(row)[:, None]; d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(mid, axis=0), axis=1))]; off = V - mid[row]
    return d[row], np.linalg.norm(off, axis=1) * np.sign(off[:, 0])


def along(V):
    """每个顶点在叶子上的位置，根 0 到尖 1。"""
    d = lay_flat(V)[0]; return d / max(d.max(), 1e-6)


def tint(q, own):
    """草叶材质只读顶点色：G 遮蔽（丛心和根部暗），B 根到尖，A 每片叶子一个随机数。q 是离丛心多远，0..1。"""
    def f(V):
        t = along(V); return np.stack([np.full(len(V), 0.5), 1 - (0.65 - 0.30 * q) * (1 - t) ** 1.5, t, np.full(len(V), own)], 1)
    return f


def clump(piece, r, length, n, kinds, rng):
    """一丛：越靠外越往外倒、越短；转角按黄金角散开，不会挤成一排。"""
    for i in range(n):
        q = np.sqrt((i + 0.5) / n); a = i * 137.508 + rng.uniform(-25, 25); tilt = 4 + 24 * q + rng.uniform(-6, 6); long = length * (1.05 - 0.35 * q) * rng.uniform(0.70, 1.10)
        M = R("y", a) @ T(0, -0.05, 0.75 * r * q) @ R("x", tilt) @ R("y", rng.uniform(-35, 35)) @ S(long * rng.uniform(0.72, 1.0), long, long)
        yield Place(f"{kinds[int(rng.integers(len(kinds)))]}", M, piece, group="reed", grain=(0, 1, 0), color=tint(q, rng.uniform()), lod_max=9 if i % 6 == 0 else 2 if i % 3 == 0 else i % 3 - 1)


def make():
    rng = np.random.default_rng(505); pl = []; layout = {}
    for name, spots, kinds in (("tall", TALL, ["tall_a", "tall_b", "tall_c", "tall_c", "tall_d"]), ("short", SHORT, ["short_a", "short_b"])):
        for i, (x, z, r, length, n) in enumerate(spots):
            piece = f"{name}_{i + 1}"; y = float(ground.height(np.array([x]), np.array([z]))[0]); layout[piece] = [T(x, y, z)]; pl += clump(piece, r, length, n, kinds, rng)
    return Asset("shore_reeds", [], pl, prepare=prepare, layout=layout, res=512, cage=0.01, micro=0.01, lods=(0.8, 0.6, 0.45), lod_err=(0.01, 0.03, 0.08))


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); return {"最高的叶尖": (P[:, 1].max(), 2.3, 0.4), "最左": (P[:, 0].min(), -11.2, 0.7), "最右": (P[:, 0].max(), 17.8, 0.7)}
