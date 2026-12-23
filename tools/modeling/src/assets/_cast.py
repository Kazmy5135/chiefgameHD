"""旧铸铁和甲壳的高模雕刻：磕坑、麻点、凿痕、铸造起伏。沸蟹用；别的铁件也能用。

每个函数收 (P, N)，返回 (沿法线的位移 米, 标记 0-1)。标记烘进遮罩 A 通道：金属是积锈，角质是发红。"""
import hashlib
import inspect
import pickle
from pathlib import Path

import numpy as np

from pipeline.sculta import ROOT

from . import _soft as soft


def refine(V, F, times):
    """每个三角一分为四。新点沿弧面鼓出去，不是落在弦上，圆的地方不会露出棱面。"""
    V, F, _ = soft.weld(V, F); N = soft.vertex_normals(V, F)
    for _ in range(times):
        e = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1); u, inv = np.unique(e, axis=0, return_inverse=True); a, b = u[:, 0], u[:, 1]; d = V[b] - V[a]
        bend = ((d * N[b]).sum(1, keepdims=True) * N[b] - (d * N[a]).sum(1, keepdims=True) * N[a]) / 8
        mid = (V[a] + V[b]) / 2 + np.where((N[a] * N[b]).sum(1, keepdims=True) > 0.8, bend, 0); n = N[a] + N[b]; m = (inv.reshape(3, -1) + len(V)).T
        V = np.concatenate([V, mid]); N = np.concatenate([N, n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)])
        F = np.concatenate([np.stack([F[:, 0], m[:, 0], m[:, 2]], 1), np.stack([m[:, 0], F[:, 1], m[:, 1]], 1), np.stack([m[:, 2], m[:, 1], F[:, 2]], 1), m])
    return V, F, N


def carve(name, prims, times, fn):
    """加密再雕。结果存在 .cache 里，网格和这份代码没变就直接读。"""
    code = Path(__file__).read_text(encoding="utf8") + repr([c.cell_contents for c in fn.__closure__ or ()]) + inspect.getsource(fn) + str(times)
    key = hashlib.md5(code.encode() + b"".join(p[1].tobytes() for p in prims)).hexdigest(); f = ROOT / ".cache" / "carved" / f"{name}.pkl"; f.parent.mkdir(parents=True, exist_ok=True)
    if f.exists() and (hit := pickle.loads(f.read_bytes()))[0] == key:
        return hit[1]
    out = []
    for mat, V, F, _ in prims:
        V, F, N = refine(V, F, times); d, tint = fn(V, N); out.append((mat, V + N * d[:, None], F, np.clip(tint, 0, 1)[:, None]))
    f.write_bytes(pickle.dumps((key, out)))
    return out


def craters(P, size, share, seed, lip=0.22, stretch=None):
    """散落的坑，每 size 米一格、有 share 的格子里有。返回 -1（坑底）..lip（挤出来的边）。"""
    Q = P / size if stretch is None else P @ np.asarray(stretch, float) / size
    Q = Q + 0.16 * np.stack([soft.fbm(Q * 1.7 + k * 9.1, 2, seed + 40 + k) for k in range(3)], 1)
    a, _, g = soft.worley(Q, seed).T; r = 0.20 + 0.26 * (g / share) ** 1.5; x = a / r * (1 + 0.55 * soft.fbm(Q * 4.3, 2, seed + 50)) + 0.12 * soft.fbm(Q * 11, 2, seed + 51)       # 轮廓要豁豁牙牙，太圆像气泡
    bowl = -np.clip(1 - x ** 2, 0, 1) ** 1.5 + lip * np.exp(-((x - 1.12) / 0.22) ** 2) * (0.4 + 0.9 * soft.sstep(-0.3, 0.4, soft.fbm(Q * 2.6, 2, seed + 52)))
    return np.where(g < share, bowl * (0.45 + 0.55 * g / share), 0)


def iron(seed, big=0.010, mid=0.0045, pit=0.0022, scale=1.0):
    """锅盖和钳子的铸铁。scale 是坑的大小：锅盖 1，钳子小一半。"""
    def fn(P, N):
        s = seed; where = soft.sstep(-0.15, 0.35, soft.fbm(P * 3.1 / scale, 3, s + 1))        # 麻点成片，有的地方干净
        a = craters(P, 0.30 * scale, 0.55, s + 2); b = craters(P, 0.105 * scale, 0.46, s + 3); c = craters(P, 0.034 * scale ** 0.5, 0.55, s + 4, 0.12) * where
        turn = np.array([[1.0, 0.25, 0.1], [-0.2, 6.5, 0.3], [0.9, 0.4, 1.3]]); cut = craters(P, 0.30 * scale, 0.30, s + 5, 0.30, turn)       # 一道道凿痕
        rough = 0.0016 * soft.fbm(P * 11 / scale, 3, s + 6) + 0.0009 * soft.fbm(P * 34, 3, s + 7)
        d = big * a + mid * b + pit * c + 0.55 * mid * cut + rough * min(1.0, scale + 0.3)
        rust = 0.75 * np.clip(-c, 0, 1) + 0.6 * soft.sstep(0.35, 0.9, -a) * soft.sstep(-0.1, 0.4, soft.fbm(P * 16, 3, s + 8)) + 0.5 * np.clip(-cut, 0, 1)
        return d, rust
    return fn


def dents(P, size, share, seed):
    """零散的浅坑，边沿是圆的、不挤边：坑边一尖，烘出来就算凸棱，材质会沿着它磨出一圈圈亮纹。返回 -1..0。"""
    Q = P / size + 0.10 * np.stack([soft.fbm(P / size * 1.3 + k * 9.1, 2, seed + 40 + k) for k in range(3)], 1)
    a, _, g = soft.worley(Q, seed).T; x = a / (0.22 + 0.22 * g / share)
    return np.where(g < share, -np.clip(1 - x ** 2, 0, 1) ** 2.5 * (0.4 + 0.6 * g / share), 0)


def lumps(seed, amp=1.0):
    """钳子的铸铁：大块的缓起伏，上面零散几个小坑和磕碰，其余地方干净。磨亮只留给真正的棱。"""
    def fn(P, N):
        s = seed; b = dents(P, 0.095, 0.55, s + 2); c = dents(P, 0.038, 0.34, s + 3)
        d = 0.0110 * soft.fbm(P * 7.5, 2, s) + 0.0060 * soft.fbm(P * 17, 2, s + 1) + 0.0062 * b + 0.0026 * c + 0.0002 * soft.fbm(P * 60, 2, s + 4)
        return amp * d, 0.55 * soft.sstep(0.3, 0.9, -b) * soft.sstep(-0.1, 0.4, soft.fbm(P * 16, 3, s + 8)) + 0.5 * soft.sstep(0.3, 0.9, -c)
    return fn


def horn(seed, amp=1.0, along=1):
    """甲壳：细麻点、浅磕痕、顺着生长方向一圈圈的细棱。along 是长向。"""
    def fn(P, N):
        s = seed; stretch = np.full(3, 9.0); stretch[along] = 60.0
        c = craters(P, 0.026, 0.40, s, 0.10) * soft.sstep(-0.2, 0.3, soft.fbm(P * 6, 2, s + 1)); b = craters(P, 0.085, 0.30, s + 2)
        d = 0.0013 * c + 0.0032 * b + 0.0011 * soft.fbm(P * stretch, 3, s + 3) + 0.0018 * soft.fbm(P * 13, 3, s + 4)
        return amp * d, np.zeros(len(P))
    return fn


def fibre(seed, amp=1.0):
    """蟹腿的角质：顺着 Y 的缓起伏，加几处浅磕痕。细竖纹由材质出，这里再刻沟会叠成木头。"""
    def fn(P, N):
        s = seed; Q = P + 0.006 * np.stack([soft.fbm(P * 7 + k * 5.3, 2, s + 20 + k) for k in range(3)], 1) * [1, 0, 1]
        d = 0.0016 * soft.fbm(Q * [16.0, 2.0, 16.0], 2, s) + 0.0014 * soft.fbm(P * 13, 2, s + 6) + 0.0026 * dents(P, 0.085, 0.30, s + 2)
        return amp * d, np.zeros(len(P))
    return fn


def flesh(seed, amp=0.004, rings=30.0):
    """关节的湿肉：绕着 Y 轴一圈圈的软褶，时断时续。rings 是每米几圈。"""
    def fn(P, N):
        wave = 1.1 * soft.fbm(P * 7, 2, seed) + 0.35 * soft.fbm(P * 22, 2, seed + 1); depth = 0.45 + 0.55 * soft.sstep(-0.3, 0.3, soft.fbm(P * 9, 2, seed + 2))
        return amp * soft.soft_folds(P[:, 1] * rings + wave, 1.6) * depth + 0.25 * amp * soft.fbm(P * 40, 2, seed + 3), np.zeros(len(P))
    return fn


def cracked(seed, lines, depth=0.010, width=0.004):
    """甲片：horn 再加几条裂缝。lines 是局部 XY 平面上的折线。"""
    base = horn(seed, 1.2, 0)

    def fn(P, N):
        d, t = base(P, N); jag = 0.007 * soft.fbm(P * 45, 3, seed + 9); near = np.full(len(P), 9.0)
        for line in lines:
            for (ax, ay), (bx, by) in zip(line[:-1], line[1:]):
                u = np.clip(((P[:, 0] - ax) * (bx - ax) + (P[:, 1] - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2), 0, 1); near = np.minimum(near, np.hypot(P[:, 0] - ax - u * (bx - ax), P[:, 1] - ay - u * (by - ay)))
        near = np.abs(near + jag); return d - depth * np.exp(-(near / width) ** 2) + 0.0012 * np.exp(-((near - 2.4 * width) / width) ** 2), t
    return fn
