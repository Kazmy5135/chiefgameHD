"""巴尔托的脸和脖子：把一张绕头的规整网格贴到 Sculta 出的头骨、脖子上，嘴缝、眼窝、皱纹都在这张网格上雕。
高模就是整张网格，低模由它减面得来，两份共用一套展开。坐标：原点在 head 骨，米，+Y 上，+Z 是脸的朝向，+X 是他的左边。"""
import numpy as np
from numba import njit, prange
from scipy.ndimage import gaussian_filter, map_coordinates

from assets._soft import fbm, ridge, spline, sstep
from pipeline import bvh
from pipeline.xf import R, S, T

NU, NV = 480, 440                                     # 绕头一圈、从帽子里到领口里
EYE = np.array([0.0385, 0.0610, 0.0820]); EYE_R = 0.0155
LID_R = EYE_R + 0.0011                                # 会动的眼皮壳；皮肤上那圈眼眶再厚一点，盖住它的根
MOUTH_W = 0.0365                                      # 嘴角到正中
SLIT = 4e-5                                           # 上下唇之间留这么一点，两边的点才不会被并成一个
PIVOT = np.array([0.0, 0.012, 0.012])                 # 下颌的转轴
# 每一排大致落在哪：正面 (高, 往前)、侧面 (高, 往外)、背面 (高, 往后)，射线的起点 (高, 往前)。真正的位置由射线打在头骨上定
ROWS = np.array([
    # v      正面            侧面            背面            起点
    [0.00, 0.140, 0.085, 0.140, 0.080, 0.125, 0.090, 0.110, 0.000],
    [0.12, 0.104, 0.103, 0.100, 0.088, 0.080, 0.103, 0.090, 0.000],
    [0.20, 0.083, 0.112, 0.080, 0.089, 0.055, 0.100, 0.075, 0.000],
    [0.29, 0.060, 0.100, 0.057, 0.088, 0.030, 0.096, 0.064, 0.000],
    [0.38, 0.030, 0.138, 0.032, 0.088, 0.008, 0.090, 0.050, 0.000],
    [0.45, 0.004, 0.125, 0.008, 0.088, -0.012, 0.085, 0.040, 0.000],
    [0.53, -0.019, 0.110, -0.016, 0.086, -0.032, 0.085, 0.020, 0.000],
    [0.61, -0.045, 0.112, -0.042, 0.083, -0.055, 0.088, -0.010, 0.000],
    [0.69, -0.080, 0.120, -0.068, 0.078, -0.080, 0.090, -0.025, 0.000],
    [0.76, -0.108, 0.085, -0.092, 0.075, -0.103, 0.093, -0.045, -0.005],
    [0.83, -0.128, 0.054, -0.120, 0.080, -0.128, 0.097, -0.100, -0.018],
    [0.92, -0.180, 0.050, -0.180, 0.078, -0.180, 0.100, -0.175, -0.027],
    [1.00, -0.245, 0.035, -0.245, 0.060, -0.245, 0.080, -0.245, -0.030]])


@njit(parallel=True, cache=True)
def _far_hit(nodes, order, tri, O, D):
    """射线最远的一个交点，没有就是 -1。"""
    out = np.full(len(O), -1.0)
    for r in prange(len(O)):
        st = np.empty(64, np.int64); st[0] = 0; n = 1; o, d = O[r], D[r]; best = -1.0
        while n:
            n -= 1; q = nodes[st[n]]; t0, t1 = 0.0, 1e9
            for k in range(3):
                i = 1.0 / d[k] if abs(d[k]) > 1e-12 else 1e12; a, b = (q[k] - o[k]) * i, (q[4 + k] - o[k]) * i; t0 = max(t0, min(a, b)); t1 = min(t1, max(a, b))
            if t0 > t1:
                continue
            if q[7] == 0:
                st[n] = int(q[3]); st[n + 1] = int(q[3]) + 1; n += 2; continue
            for j in range(int(q[3]), int(q[3]) + int(q[7])):
                a, b, c = tri[order[j]]; e1, e2 = b - a, c - a; h = np.cross(d, e2); det = e1 @ h
                if abs(det) < 1e-16:
                    continue
                s = o - a; u = (s @ h) / det; w = np.cross(s, e1); v = (d @ w) / det
                if u >= -1e-6 and v >= -1e-6 and u + v <= 1 + 1e-6:
                    best = max(best, (e2 @ w) / det)
        out[r] = best
    return out


def cast(V, F, O, D):
    nodes, order = bvh.build(V[F].astype(np.float32)); s = O.shape[:-1]
    return _far_hit(nodes.astype(float), order.astype(np.int64), V[F].astype(float), O.reshape(-1, 3), D.reshape(-1, 3)).reshape(s)


def guide():
    """返回每个格点的射线起点和方向，(NV, NU+1, 3)。最后一列和第一列是同一处（后脑正中的接缝）。"""
    from scipy.interpolate import PchipInterpolator
    v = np.linspace(0, 1, NV); q = PchipInterpolator(ROWS[:, 0], ROWS[:, 1:])(v)[:, None]; t = np.linspace(-np.pi, np.pi, NU + 1); a = (t - 0.42 * np.sin(t))[None]; s, c = np.sin(a), np.cos(a)
    f = np.where(c > 0, np.abs(c) ** 1.3, 0); b = np.where(c < 0, np.abs(c) ** 1.3, 0); y = q[..., 0] * f + q[..., 4] * b + q[..., 2] * (1 - f - b)
    r = 1 / np.sqrt((s / q[..., 3]) ** 2 + (c / np.where(c > 0, q[..., 1], q[..., 5])) ** 2); T = np.stack([r * s, np.broadcast_to(y, r.shape), r * c], -1); O = np.stack([0 * r, q[..., 6] + 0 * r, q[..., 7] + 0 * r], -1); D = T - O
    return O, D / np.linalg.norm(D, axis=-1, keepdims=True)


def smooth(P, s):
    """格点上的高斯平滑，绕头一圈接上。"""
    w = P[:, :-1]; w = np.stack([gaussian_filter(w[..., k], s, mode=("nearest", "wrap")) for k in range(w.shape[-1])], -1); return np.concatenate([w, w[:, :1]], 1)


def grid_normals(P):
    Q = np.concatenate([P[:, -2:-1], P, P[:, 1:2]], 1); du = Q[:, 2:] - Q[:, :-2]; n = np.cross(np.gradient(P, axis=0), du); return n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-12)


# ===== 雕刻用的几把刀。x 一律先取绝对值，左右一起雕 =====
def blob(P, c, r, one=False):
    """椭球形的软笔刷，中心 1，往外落到 0。"""
    Q = P.copy()
    if not one:
        Q[..., 0] = np.abs(Q[..., 0])
    return np.exp(-(((Q - c) / r) ** 2).sum(-1))


@njit(parallel=True, cache=True)
def _to_line(X, q):
    out = np.empty((len(X), 2)); m = len(q) - 1
    for n in prange(len(X)):
        best, at = 1e9, 0.0
        for i in range(m):
            d0, d1, d2 = q[i + 1, 0] - q[i, 0], q[i + 1, 1] - q[i, 1], q[i + 1, 2] - q[i, 2]; a, b, c = X[n, 0] - q[i, 0], X[n, 1] - q[i, 1], X[n, 2] - q[i, 2]
            t = min(1.0, max(0.0, (a * d0 + b * d1 + c * d2) / (d0 * d0 + d1 * d1 + d2 * d2))); r = (a - t * d0) ** 2 + (b - t * d1) ** 2 + (c - t * d2) ** 2
            if r < best:
                best = r; at = (i + t) / m
        out[n, 0] = np.sqrt(best); out[n, 1] = at
    return out


def stroke(P, pts, one=False):
    """到一条过点的平滑曲线的 (距离, 走到哪 0-1)。"""
    c, n = spline(np.asarray(pts, float)); X = P.reshape(-1, 3).copy()
    if not one:
        X[:, 0] = np.abs(X[:, 0])
    r = _to_line(X, c(np.linspace(0, n, 40))); return r[:, 0].reshape(P.shape[:-1]), r[:, 1].reshape(P.shape[:-1])


def crease(P, pts, width, depth, lip=0.5, one=False, ends=0.25):
    """一道皱褶：中间一条沟，两边各鼓起一点。返回沿法线的位移。"""
    d, t = stroke(P, pts, one); k = np.minimum(1, np.minimum(t, 1 - t) / ends + 0.02); k = k * k * (3 - 2 * k); x = d / width
    return k * depth * (-np.exp(-x * x * 2.2) + lip * np.exp(-((x - 1.7) / 0.8) ** 2))


mouth_y = lambda x: -0.0165 - 0.0125 * (np.abs(x) / MOUTH_W) ** 1.9 - 0.0008 * np.exp(-(x / 0.0085) ** 2)      # 嘴缝：中间高，两角往下撇


def almond(x, y):
    """眼睛张开的那一块，局部坐标（x 往外）。大于 0 在里面，数值约等于离边的米数。眼角外高内低，上沿压得平。"""
    c = 0.0009 + 0.10 * x; u = np.clip(1 - (x / 0.0142) ** 2, -3, 1); top = c + 0.0017 * np.sign(u) * np.abs(u) ** 0.6; bot = c - 0.0045 * np.sign(u) * np.abs(u) ** 0.75
    return np.minimum(top - y, y - bot) - 1.2 * np.maximum(np.abs(x) - 0.0142, 0)


def shape(skull, neck):
    """贴上去、雕好。返回 (大形 P, 细节后的 P)，都是 (NV, NU+1, 3)。"""
    O, D = guide(); a, b = cast(*skull, O, D), cast(*neck, O, D); a = np.where(a < 0, 0, a); b = np.where(b < 0, 0, b)
    k = 0.018; h = np.clip(0.5 + 0.5 * (a - b) / k, 0, 1); r = np.where((a > 0) & (b > 0), b + (a - b) * h + k * h * (1 - h), np.maximum(a, b)); P = smooth(O + D * r[..., None], (1.2, 1.2))
    P = align_mouth(P); P = features(P); return P


def align_mouth(P):
    """沿每一列挪一挪，让第 ROW_M 排正好落在嘴缝上。"""
    v = np.arange(NV); out = P.copy(); x = P[ROW_M, :, 0]; near = sstep(0.075, 0.045, np.abs(x)) * (P[ROW_M, :, 2] > 0)
    for j in np.flatnonzero(near > 0):
        lo, hi = ROW_M - NV // 9, ROW_M + NV // 9; y = P[lo:hi, j, 1]; tgt = mouth_y(np.minimum(np.abs(P[lo:hi, j, 0]), 0.048)); s = np.flatnonzero((y[:-1] > tgt[:-1]) & (y[1:] <= tgt[1:]))
        if not len(s):
            continue
        i = s[0]; f = (y[i] - tgt[i]) / ((y[i] - tgt[i]) - (y[i + 1] - tgt[i + 1])); shift = (lo + i + f - ROW_M) * near[j]; w = np.clip(1 - np.abs(v - ROW_M) / (0.16 * NV), 0, 1); w = w * w * (3 - 2 * w); src = v + shift * w
        for k in range(3):
            out[:, j, k] = np.interp(src, v, P[:, j, k])
    return out


HAT = T(0, 0.0690, 0.0000) @ R("x", -12) @ S(1.055, 1.0, 1.085)      # 直着做的帽子 -> 戴在头上，往后仰
above_brim = lambda P: (P @ np.linalg.inv(HAT)[:3, :3].T + np.linalg.inv(HAT)[:3, 3])[..., 1]
ROW_M = int(round(0.53 * (NV - 1)))


def features(P):
    N = grid_normals(P); up, fwd = np.array([0, 1.0, 0]), np.array([0, 0, 1.0]); add = lambda d: d[..., None] * N
    front = P[..., 2] > 0.02
    # 大块：咬肌、颧下的凹、人中两侧、下巴
    P = P + add(0.0045 * blob(P, (0.080, -0.046, 0.022), (0.020, 0.026, 0.024)) - 0.0050 * blob(P, (0.066, -0.016, 0.066), (0.013, 0.026, 0.024)) + 0.0025 * blob(P, (0.060, 0.030, 0.078), (0.018, 0.012, 0.02)))
    P = P + add(-0.0018 * blob(P, (0, -0.004, 0.113), (0.0042, 0.009, 0.02)) - 0.0022 * blob(P, (0, -0.037, 0.110), (0.022, 0.0055, 0.03)) + 0.0020 * blob(P, (0, -0.074, 0.12), (0.022, 0.016, 0.03)) - 0.0020 * blob(P, (0.002, -0.080, 0.122), (0.0022, 0.0045, 0.02), True))
    # 眉心两道竖纹、鼻根横纹、额上一道
    N = grid_normals(P); d = crease(P, [(0.0070, 0.130, 0.105), (0.0056, 0.102, 0.116), (0.0060, 0.088, 0.120), (0.0110, 0.0745, 0.112)], 0.0058, 0.0008, 0.15, ends=0.3) + 0.0035 * blob(P, (0, 0.086, 0.118), (0.0036, 0.013, 0.02)) + 0.0030 * blob(P, (0.0135, 0.084, 0.118), (0.0055, 0.010, 0.02)) + crease(P, [(-0.013, 0.0700, 0.105), (0, 0.0665, 0.114), (0.013, 0.0700, 0.105)], 0.0024, 0.0022, 0.4, one=True, ends=0.4) + crease(P, [(-0.020, 0.110, 0.112), (0.010, 0.1075, 0.112), (0.034, 0.112, 0.105), (0.058, 0.106, 0.085)], 0.0040, 0.0009, 0.3)
    # 法令纹、嘴角往下的一道、腮上一道
    d += crease(P, [(0.0325, 0.0165, 0.108), (0.0405, 0.0010, 0.103), (0.0480, -0.0190, 0.096), (0.0490, -0.0420, 0.094)], 0.0052, 0.0056, 0.08, ends=0.30) + 0.0040 * np.exp(-(stroke(P, [(0.0430, 0.0170, 0.102), (0.0525, 0.0000, 0.095), (0.0580, -0.0220, 0.088)])[0] / 0.0085) ** 2) + crease(P, [(0.0390, -0.0300, 0.099), (0.0420, -0.0420, 0.099), (0.0410, -0.0550, 0.102)], 0.0045, 0.0020, 0.15, ends=0.5) + crease(P, [(0.0640, 0.0060, 0.075), (0.0640, -0.0180, 0.074), (0.0600, -0.0450, 0.076)], 0.0075, 0.0022, 0.3)
    # 鼻翼后面的沟
    d += crease(P, [(0.0210, 0.0290, 0.115), (0.0310, 0.0240, 0.109), (0.0355, 0.0130, 0.106), (0.0300, 0.0030, 0.107)], 0.0040, 0.0012, 0.0, ends=0.5)
    P = P + add(d)
    # 鼻孔：从底下往上挖
    P = P + (0.0075 * blob(P, (0.0112, 0.0035, 0.1225), (0.0046, 0.0075, 0.0075)))[..., None] * np.array([0, 0.9, -0.2])
    P = eyes(P); P = lips(P); P = P + (0.0011 * blob(P, (-0.034, -0.026, 0.100), (0.016, 0.014, 0.03), True) - 0.0009 * blob(P, (0.034, -0.030, 0.100), (0.016, 0.014, 0.03), True))[..., None] * up      # 嘴角一高一低，脸才不死板
    P = neck_folds(P)
    P = P - (0.013 * sstep(0.004, 0.026, above_brim(P)))[..., None] * grid_normals(P)      # 帽子底下的头皮收进去，不从帽沿顶出来
    n = fbm(P.reshape(-1, 3) * 28, 3, 5).reshape(P.shape[:2]); return P + (0.0011 * n)[..., None] * grid_normals(P)


def eyes(P):
    for s in (1, -1):
        x, y = (P[..., 0] * s - EYE[0]), P[..., 1] - EYE[1]; rho = np.hypot(x, y); m = (P[..., 2] > 0.04) & (rho < 0.034); a = almond(x, y); ball = lambda R: EYE[2] + np.sqrt(np.maximum(R * R - rho * rho, (0.35 * R) ** 2)); z = P[..., 2]
        # 贴着眼球的一圈眼皮，往外化进眉骨和颧；上眼皮上头再压一道折
        near = sstep(0.0125, 0.0025, -a) * m; z = z + near * (ball(EYE_R + 0.0026) - z); inside = sstep(-0.0004, 0.0010, a) * m; z = z + inside * (ball(EYE_R - 0.0035) - z)
        P = P.copy(); P[..., 2] = z
    N = grid_normals(P); d = crease(P, [(0.0250, 0.0650, 0.094), (0.0340, 0.0672, 0.100), (0.0450, 0.0675, 0.096), (0.0540, 0.0640, 0.085)], 0.0020, 0.0018, 0.3) + crease(P, [(0.0225, 0.0550, 0.093), (0.0320, 0.0475, 0.097), (0.0440, 0.0470, 0.096), (0.0560, 0.0540, 0.086)], 0.0034, 0.0019, 0.35) + crease(P, [(0.0580, 0.0610, 0.082), (0.0680, 0.0580, 0.072)], 0.0025, 0.0012)
    return P + d[..., None] * N


def lips(P):
    """嘴缝往里收，下唇底下一道影。"""
    x = P[..., 0]; g = np.clip(1 - (x / (MOUTH_W + 0.004)) ** 2, 0, 1) ** 0.5 * (P[..., 2] > 0.05); y = P[..., 1] - mouth_y(x)
    z = -0.0052 * np.exp(-(y / 0.0022) ** 2) + 0.0016 * np.exp(-((y - 0.0055) / 0.0032) ** 2) + 0.0022 * np.exp(-((y + 0.0065) / 0.0040) ** 2); P = P.copy(); P[..., 2] += g * z
    c = blob(P, (MOUTH_W + 0.0015, mouth_y(MOUTH_W), 0.098), (0.005, 0.005, 0.012)); P[..., 2] -= 0.0030 * c; return P


def neck_folds(P):
    """后颈三道肉褶、脖子两侧的筋、喉结。"""
    N = grid_normals(P); a = np.arctan2(P[..., 0], -P[..., 2]); d = 0 * a
    for y0, dep, w, tilt in ((-0.040, 0.0026, 0.0052, 0.10), (-0.067, 0.0040, 0.0058, -0.07)):
        y = P[..., 1] - y0 - 0.012 * (np.abs(a) / 1.2) ** 2 - 0.0022 * np.sin(a * 2.7 + y0 * 90) - tilt * P[..., 0]; k = sstep(1.15, 0.25, np.abs(a - 2 * tilt)); d += k * dep * (-np.exp(-(y / w) ** 2 * 2) + 0.85 * np.exp(-((y - 0.013) / 0.010) ** 2))
    t, u = stroke(P, [(0.078, -0.035, 0.000), (0.062, -0.100, 0.030), (0.026, -0.170, 0.050)]); d += 0.0045 * np.exp(-(t / 0.011) ** 2) * sstep(-0.085, -0.11, P[..., 1]); d += 0.0040 * blob(P, (0, -0.143, 0.052), (0.011, 0.013, 0.02))
    return P + d[..., None] * N


# ===== 出网格 =====
def pocket(L):
    """嘴里：从上唇沿往里、往下、再回到下唇沿的一只口袋。L 是嘴缝上的点 (n,3)。返回 (K, n, 3)。"""
    prof = np.array([(0, 0), (0.0035, -0.004), (0.0125, -0.013), (0.0120, -0.036), (-0.0125, -0.036), (-0.0135, -0.013), (-0.0035, -0.004), (0, 0)]); s = np.clip(1 - (L[:, 0] / MOUTH_W) ** 2, 0, 1) ** 0.6
    s[[0, -1]] = 0; return np.stack([L + np.stack([0 * s, h * s, f * s], 1) for h, f in prof])


def quads(m, n):
    i = np.arange(m * n).reshape(m, n); a, b, c, d = i[:-1, :-1], i[1:, :-1], i[1:, 1:], i[:-1, 1:]; return np.stack([np.stack([a, b, c], -1), np.stack([a, c, d], -1)], 2).reshape(-1, 3)


def unroll(P, step=6, turns=60):
    """整张格子摊平成米制的展开：先按弧长铺，再在稀一点的格子上做保刚松弛（局部转、整体解），最后插值回来。(NV, NU+1, 2)"""
    from scipy.sparse import coo_matrix
    from scipy.sparse.linalg import splu
    ri, ci = (np.unique(np.r_[np.arange(0, n, step), n - 1]) for n in P.shape[:2]); Q = P[np.ix_(ri, ci)]; seg = lambda ax: np.linalg.norm(np.diff(Q, axis=ax), axis=-1); v = np.concatenate([[0], np.cumsum(seg(0).mean(1))]); u = np.concatenate([np.zeros((len(ri), 1)), np.cumsum(seg(1), 1)], 1); mid = len(ci) // 2
    U = np.stack([u - u[:, mid:mid + 1], np.broadcast_to(v[:, None], u.shape)], -1).reshape(-1, 2); X = Q.reshape(-1, 3); F = quads(*Q.shape[:2]); e1, e2 = X[F[:, 1]] - X[F[:, 0]], X[F[:, 2]] - X[F[:, 0]]; l1 = np.linalg.norm(e1, axis=1); a = (e1 * e2).sum(1) / l1; b = np.linalg.norm(np.cross(e1, e2), axis=1) / l1
    L = np.stack([np.zeros((len(F), 2)), np.stack([l1, 0 * l1], 1), np.stack([a, b], 1)], 1); I, J, W = [], [], []      # 每个三角摊在自己的平面里；展开里三角的绕向和这里相反，下面用反射补
    for k in range(3):
        p, q = L[:, (k + 1) % 3] - L[:, k], L[:, (k + 2) % 3] - L[:, k]; w = np.clip((p * q).sum(1) / np.maximum(np.abs(p[:, 0] * q[:, 1] - p[:, 1] * q[:, 0]), 1e-12), 0.05, 8) / 2; I.append(F[:, (k + 1) % 3]); J.append(F[:, (k + 2) % 3]); W.append(w)
    i, j, w = map(np.concatenate, (I, J, W)); n = len(X); A = coo_matrix((np.r_[-w, -w, w, w], (np.r_[i, j, i, j], np.r_[j, i, i, j])), (n, n)).tolil(); A[0, 0] += 1.0; lu = splu(A.tocsc()); m = len(F); t = np.tile(np.arange(m), 3); D = np.concatenate([L[:, (k + 1) % 3] - L[:, (k + 2) % 3] for k in range(3)]); pin = U[0].copy()
    for _ in range(turns):
        d = U[i] - U[j]; S = np.stack([np.bincount(t, w * d[:, x] * D[:, y], m) for x in range(2) for y in range(2)], 1).reshape(m, 2, 2); a, _s, b = np.linalg.svd(S); G = a @ b; r = np.einsum("nxy,ny->nx", G[t], D) * w[:, None]; B = np.stack([np.bincount(i, r[:, x], n) - np.bincount(j, r[:, x], n) for x in range(2)], 1); B[0] += pin; U = lu.solve(B)
    from scipy.interpolate import RectBivariateSpline
    U = U.reshape(*Q.shape[:2], 2); return np.stack([RectBivariateSpline(ri, ci, U[..., k])(np.arange(P.shape[0]), np.arange(P.shape[1])) for k in range(2)], -1)


def mesh(P, UV):
    """返回 (V, F, UV, 嘴里的顶点从第几个开始)。UV 是 unroll 的结果。嘴缝上的点上下各一份，张嘴才分得开。"""
    V = P.reshape(-1, 3); T = UV.reshape(-1, 2); F = quads(NV, NU + 1); js = np.flatnonzero((np.abs(P[ROW_M, :, 0]) < MOUTH_W) & (P[ROW_M, :, 2] > 0)); up = ROW_M * (NU + 1) + js; inner = up[1:-1]; n0 = len(V)
    remap = np.arange(n0); remap[inner] = n0 + np.arange(len(inner)); low = (F // (NU + 1)).max(1) > ROW_M; F = np.where(low[:, None], remap[F], F); V = np.concatenate([V, V[inner] - [0, SLIT, 0]]); T = np.concatenate([T, T[inner]])
    B = pocket(P[ROW_M, js]); k, n = B.shape[:2]; B[:, 1:-1, 1] -= SLIT * np.linspace(0, 1, k)[:, None]; n1 = len(V); pu = np.cumsum(np.r_[0, np.linalg.norm(np.diff(B[0], axis=0), axis=1)]); pv = np.cumsum(np.r_[0, np.linalg.norm(np.diff(B[:, n // 2], axis=0), axis=1)])
    V = np.concatenate([V, B.reshape(-1, 3)]); T = np.concatenate([T, np.stack(np.broadcast_arrays(pu[None], UV[..., 1].max() + 0.05 + pv[:, None]), -1).reshape(-1, 2)]); G = quads(k, n) + n1
    A = np.linalg.norm(np.cross(V[G[:, 1]] - V[G[:, 0]], V[G[:, 2]] - V[G[:, 0]]), axis=1); return V, np.concatenate([F, G[A > 1e-12]]), T, n1


# ===== 贴着皮肤长出来的毛：眉毛、鬓角和后脑的发茬 =====
def patch(P, h, uv):
    """h：每个格点离皮肤多高，负的沉在皮肤下面，露不露由它和皮肤的交线定，边才圆顺；-0.001 以下的不要。返回 (V, F, UV)。"""
    F = quads(*P.shape[:2]); F = F[(h.reshape(-1)[F] > -0.001).all(1)]; u, inv = np.unique(F, return_inverse=True); return (P + h[..., None] * grid_normals(P)).reshape(-1, 3)[u], inv.reshape(-1, 3), uv.reshape(-1, 2)[u]


def brow(P, UV):
    """他左边的眉毛：里头低、又粗又齐，往外挑，尾巴收尖。"""
    pts = [(0.0100, 0.0670, 0.117), (0.0240, 0.0730, 0.119), (0.0420, 0.0810, 0.116), (0.0620, 0.0865, 0.098), (0.0830, 0.0800, 0.068)]; d, t = stroke(P, pts, True); w = np.interp(t, [0, 0.12, 0.45, 0.75, 1], [0.0074, 0.0088, 0.0086, 0.0062, 0.0014])
    v = P[..., 1] - np.interp(P[..., 0], [q[0] for q in pts], [q[1] for q in pts]); hair = fbm(np.stack([t * 5, v * 520 - 7 * t, 0 * t], -1).reshape(-1, 3), 2, 3).reshape(d.shape)
    x = d / w; h = np.where((x < 1.6) & (P[..., 2] > 0.04), (0.0040 * np.sqrt(np.clip(1 - x ** 2.2, 0, 1)) + 0.0011 * hair * sstep(1.0, 0.7, x)) * np.interp(t, [0, 0.1, 0.7, 1], [0.8, 1, 0.9, 0.5]) - 0.0045 * np.maximum(x - 0.97, 0), -1.0); return patch(P, h, UV)


HAIRLINE = [0, 1.10, 1.20, 1.32, 1.44, 1.75, 2.00, 2.35, np.pi], [0.2, 0.2, 0.052, 0.030, 0.032, 0.050, 0.018, -0.008, -0.012]      # 方位角 -> 发片下沿多高


def tufts(P, UV, count):
    """发片下沿往下渐疏的短发茬：一根一个细长三角，贴着皮肤往下长，越往下越稀越短。返回 (V, F, UV)。"""
    rng = np.random.default_rng(4); a = np.abs(np.arctan2(P[..., 0], P[..., 2])); low = np.interp(a, *HAIRLINE); drop = (low + 0.005 - P[..., 1]) / 0.036; N = grid_normals(P); down, side = np.gradient(P, axis=0), np.gradient(P, axis=1)
    seen = (a > 1.18) & (drop > 0) & (drop < 1) & ~((a > 1.42) & (a < 1.86)); w = np.where(seen, np.linalg.norm(np.cross(down, side), axis=-1) * np.clip(1 - drop, 0, 1) ** 1.6, 0).ravel(); step, side = np.linalg.norm(down, axis=-1), np.linalg.norm(side, axis=-1); Vs, Us = [], []
    get = lambda G, i, j: np.stack([map_coordinates(G[..., k], [[i], [j]], order=1)[0] for k in range(G.shape[-1])])
    for q in rng.choice(w.size, count, False, w / w.sum()):
        i, j = divmod(int(q), P.shape[1]); k = 1 - 0.6 * drop[i, j]; L = rng.uniform(0.006, 0.010) * k / step[i, j]; W = rng.uniform(0.0006, 0.0010) * k / side[i, j]; lean = rng.normal(0, 0.18) * L * step[i, j] / side[i, j]
        for di, dj in ((0, -W), (0, W), (L, lean)):
            r = min(i + di, P.shape[0] - 1); c = (j + dj) % (P.shape[1] - 1); Vs.append(get(P, r, c) + 0.0005 * get(N, r, c)); u = get(UV, r, np.clip(j + dj, 0, P.shape[1] - 1)); Us.append((u[1], -u[0]))
    V = np.array(Vs); F = np.arange(3 * count).reshape(-1, 3); out = V[F].mean(1) * [1, 0, 1]; flip = (np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]) * out).sum(1) < 0; F[flip] = F[flip][:, ::-1]; return V, F, np.array(Us)


def stubble_hair(P, UV):
    """帽子底下露出来的短发：两边鬓角、后脑一圈。"""
    a = np.arctan2(P[..., 0], P[..., 2]); t = np.abs(a); y = P[..., 1]; n = fbm(np.stack([a * 26, y * 45, 0 * y], -1).reshape(-1, 3), 3, 9).reshape(y.shape); s = fbm(np.stack([a * 150 + 30 * y, y * 40, 0 * y], -1).reshape(-1, 3), 2, 11).reshape(y.shape)
    low = np.interp(t, HAIRLINE[0], HAIRLINE[1]); d = y - low - 0.004 * n; h = np.where(y < 0.14, 0.0030 * np.sqrt(np.clip(d / 0.022, 0, 1)) * (0.92 + 0.4 * s) - 0.30 * np.maximum(-d, 0), -1.0)
    return patch(P, h, np.stack([UV[..., 1], -UV[..., 0]], -1))


def lid(up=True, n=22, m=10):
    """一片眼皮：绕眼珠中心转的薄壳，边是圆的。静止时上眼皮盖住虹膜上头一点。"""
    e = np.radians(7.5 if up else -13.5); far = np.radians(105 if up else -85); b = np.radians(np.linspace(-78, 78, n)); prof = [(e + (far - e) * (1 - i / m) ** 1.5, LID_R + 0.0004) for i in range(m)] + [(e, LID_R + 0.0002), (e - (0.018 if up else -0.018), LID_R - 0.0003), (e, EYE_R + 0.0002), (e + (far - e) * 0.25, EYE_R + 0.0002)]
    V = np.stack([np.stack([r * np.sin(b), r * np.cos(b) * np.sin(q), r * np.cos(b) * np.cos(q)], -1) for q, r in prof]); F = quads(len(prof), n); F = F if up else F[:, ::-1]
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(V[:, n // 2], axis=0), axis=1))]); return V.reshape(-1, 3), F, np.stack(np.broadcast_arrays(b[None] * EYE_R, s[:, None]), -1).reshape(-1, 2)


def neck_weight(P):
    """每个格点归头多少、归脖子多少、归胸口多少，(NV, NU+1, 3)。正面按下巴底算，背后按发际线底下算。"""
    v = np.linspace(0, 1, NV)[:, None]; a = np.abs(np.arctan2(P[..., 0], P[..., 2])); mid = np.interp(a, [0, 0.6, 1.5, 2.3, np.pi], [0.815, 0.81, 0.755, 0.62, 0.585]); half = np.interp(a, [0, 0.6, 1.5, 2.3, np.pi], [0.055, 0.060, 0.075, 0.10, 0.11])
    down = sstep(-half, half, v - mid); chest = sstep(-0.080, -0.160, P[..., 1]); return np.stack([1 - down, down * (1 - chest), down * chest], -1)


def jaw_weight(P, lower):
    """归下颌多少。嘴缝上下是断开的：上唇 0、下唇 1，过了嘴角往耳根慢慢化开。lower：在嘴缝下边的点。"""
    x = np.abs(P[..., 0]); q = P - PIVOT; a = np.degrees(np.arctan2(q[..., 1], np.maximum(q[..., 2], 1e-3))); xc = np.minimum(x, 0.05); line = np.degrees(np.arctan2(mouth_y(xc) - PIVOT[1], np.maximum(q[..., 2], 0.02)))
    wide = np.interp(x, [0, 0.026, MOUTH_W, 0.06], [2.0, 5.0, 13.0, 17.0]); w = sstep(wide, -wide, a - line)
    k = 0.5 * sstep(MOUTH_W, 0.022, x); w = np.where(x < MOUTH_W, np.where(lower, np.maximum(w, 0.5 + k), np.minimum(w, 0.5 - k)), w)
    return w * sstep(-0.005, 0.045, P[..., 2])


def brow_weight(P):
    """皱眉时皮肤跟着眉毛走多少，左边。"""
    return 0.65 * np.exp(-((stroke(P, [(0.0105, 0.0750, 0.117), (0.0380, 0.0830, 0.117), (0.0600, 0.0840, 0.098)], True)[0]) / 0.0125) ** 2)


def scalp(P):
    """发际线往下三厘米慢慢淡掉的发根：1 是发片底下，0 是光皮肤。"""
    a = np.abs(np.arctan2(P[:, 0], P[:, 2])); return sstep(-0.030, 0.004, P[:, 1] + fbm(P * 60, 2, 21) * 0.004 - np.interp(a, *HAIRLINE)) ** 1.5 * sstep(1.10, 1.22, a)


def beard(P):
    """胡茬浓度：唇上、腮、下巴，连到鬓角，往脖子化开。"""
    x, y, z = P[:, 0], P[:, 1], P[:, 2]; a = np.abs(np.arctan2(x, z)); n = fbm(P * 60, 2, 21) * 0.004; top = np.interp(a, [0, 0.36, 0.50, 0.85, 1.12, 1.24, 1.42, 1.60, 1.70, 2.0, 2.3, np.pi], [0.010, 0.008, -0.004, -0.004, 0.006, 0.040, 0.050, 0.020, -0.02, -0.03, 0.0, 0.0]); soft = np.interp(a, [0, 0.5, 1.2, 2.0, np.pi], [0.006, 0.012, 0.010, 0.02, 0.012])
    up = 1 - sstep(top - soft, top + soft, y + n); low = np.interp(a, [0, 1.0, 1.6, 2.0, np.pi], [-0.118, -0.100, -0.065, -0.050, -0.045]); dn = sstep(low - 0.030, low + 0.012, y + n); k = np.interp(a, [0, 1.5, 1.8, np.pi], [1, 1, 0.45, 0.6])
    lips = np.exp(-((y - mouth_y(np.minimum(np.abs(x), 0.05)) + 0.002) / 0.0062) ** 4) * (np.abs(x) < 0.034) * (z > 0.06); return np.maximum(up * dn * k * (1 - 0.85 * lips), scalp(P))


def socket(P):
    """眼窝：眉毛底下到眼角一片压暗，眼神才凶。"""
    return np.clip(blob(P, (EYE[0] - 0.004, EYE[1] + 0.004, 0.095), (0.021, 0.0085, 0.03)), 0, 1)


def frown_lines(P):
    """眉心两道竖纹的范围：形体留着，遮罩里的积垢减轻，不然像两道刀疤。"""
    return np.clip(sum(blob(P, (x, 0.106, 0.115), (0.007, 0.024, 0.03)) for x in (-0.006, 0.006)), 0, 1)


def flush(P):
    """发红：鼻头、颧、眼周、唇、下眼皮。"""
    b = lambda c, r: blob(P, c, r); lips = np.exp(-((P[:, 1] - mouth_y(np.minimum(np.abs(P[:, 0]), 0.05)) + 0.0025) / 0.0050) ** 2) * (np.abs(P[:, 0]) < 0.033) * (P[:, 2] > 0.06)
    return np.clip(0.85 * b((0, 0.018, 0.142), (0.020, 0.018, 0.028)) + 0.55 * b((0.020, 0.012, 0.115), (0.010, 0.010, 0.02)) + 0.55 * b((0.054, 0.024, 0.085), (0.024, 0.017, 0.035)) + 0.45 * b((0.037, 0.052, 0.098), (0.020, 0.010, 0.02)) + 0.40 * b((0.018, 0.062, 0.10), (0.008, 0.010, 0.02)) + 0.5 * lips + 0.35 * b((0.074, 0.0, 0.05), (0.02, 0.03, 0.04)), 0, 1)


def teeth(tip, k, m, n=8):
    """一排牙，做成一整条弧面，牙和牙之间是竖沟。tip：牙尖离嘴缝多高；k=1 上排、-1 下排；m 每颗横着分几段。返回 (V, F, UV)。"""
    q = np.linspace(-1.02, 1.02, n * m + 1); g = np.abs(np.sin(np.linspace(0, n * np.pi, n * m + 1))) if m > 2 else np.where(np.arange(n * m + 1) % m, 1.0, 0.0); prof = np.array([(0.0110, -0.0010), (0.0050, 0.0004), (0.0010, 0.0), (0.0, -0.0014), (0.0004, -0.0040), (0.0090, -0.0050)])      # (离牙尖, 往外)
    r = 0.0305 + 0.0013 * k; V = np.stack([np.stack([(r + o + 0.0014 * np.sqrt(g)) * np.sin(q), 0 * q + mouth_y(0) + tip + k * (h + 0.0008 * (1 - g) * (h < 0.002)), 0.0732 + (r + 0.0018 + o + 0.0014 * np.sqrt(g)) * np.cos(q)], -1) for h, o in prof]); F = quads(len(prof), len(q)); c = np.cumsum(np.r_[0, np.linalg.norm(np.diff(prof, axis=0), axis=1)]); return V.reshape(-1, 3), F if k > 0 else F[:, ::-1], np.stack(np.broadcast_arrays(r * q[None], c[:, None]), -1).reshape(-1, 2)
