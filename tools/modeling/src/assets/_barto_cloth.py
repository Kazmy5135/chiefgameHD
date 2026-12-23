"""巴尔托衣服上的褶子、缝线、压痕、磨旧：在高模上雕，大起伏也压进低模。
每件衣服先摊成两个米制坐标 (u 绕一圈, v 沿长向)，褶子是上面的一段段弧线，缝线是折线。遮罩 B 是磨旧，A 是贴着缝线和卷边。"""
import numpy as np
from numba import njit, prange
from scipy.spatial import cKDTree

from assets import _soft
from assets._heavy import emboss

sstep = _soft.sstep


@njit(parallel=True, cache=True)
def _creases(U, S, period):
    """S：(k, 8) 每行 u0 v0 u1 v1 半宽 高 弓度 陡边。褶子是圆脊，一侧陡、陡的那侧脚下有一道沟；两头收细。"""
    out = np.zeros(len(U))
    for n in prange(len(U)):
        h = 0.0
        for k in range(len(S)):
            u0, v0, u1, v1, w, a, bow, st = S[k]; du, dv = u1 - u0, v1 - v0; L = np.sqrt(du * du + dv * dv); du /= L; dv /= L
            x = U[n, 0] - (u0 + u1) / 2
            if period > 0:
                x -= period * np.round(x / period)
            y = U[n, 1] - (v0 + v1) / 2; t = (x * du + y * dv) / (L / 2)
            if abs(t) >= 1.0:
                continue
            d = (-x * dv + y * du - bow * (1 - t * t)) / (w * (0.55 + 0.45 * (1 - t * t)))
            if abs(d) > 4.5:
                continue
            q = d * st; e = d * (1.55 if q > 0 else 0.85); f = np.exp(-e * e) - 0.42 * np.exp(-((q - 1.75) / 0.8) ** 2); h += a * (1 - t * t) ** 1.2 * f
        out[n] = h
    return out


def scatter(seed, n, u, v, ang, length, w, h, bow=0.012):
    """撒一把褶子：u、v 是范围，ang 是和 u 轴的夹角范围（度），其余是范围。"""
    r = np.random.default_rng(seed); q = lambda a: r.uniform(*a, n); c = np.stack([q(u), q(v)], 1); a = np.radians(q(ang)); L = q(length) / 2; d = np.stack([np.cos(a), np.sin(a)], 1) * L[:, None]
    return np.concatenate([c - d, c + d, np.stack([q(w), q(h), r.uniform(-bow, bow, n), r.choice([-1.0, 1.0], n)], 1)], 1)


def fold(u0, v0, u1, v1, w, h, bow=0.0, st=1.0):
    return np.array([[u0, v0, u1, v1, w, h, bow, st]])


def polydist(U, line, period=0.0):
    """到折线的距离，和沿线走了多远（扎针脚用）。"""
    best = np.full(len(U), 9.0); s = np.zeros(len(U)); acc = 0.0
    for a, b in zip(np.asarray(line, float)[:-1], np.asarray(line, float)[1:]):
        d = b - a; L = np.hypot(*d); x = U - a
        if period:
            x = x.copy(); x[:, 0] -= period * np.round((x[:, 0] - d[0] / 2) / period)
        t = np.clip(x @ d / L ** 2, 0, 1); q = np.hypot(*(x - t[:, None] * d).T); m = q < best; best[m] = q[m]; s[m] = acc + t[m] * L; acc += L
    return best, s


def seam(d, s, stitch=0.0065, depth=0.0022, pucker=0.0012):
    """一道缝：中间一条沟，两边微微鼓起、被线扯出小皱，外侧一道明线的针脚。"""
    h = -depth * np.exp(-(d / 0.0022) ** 2) + 0.0016 * np.exp(-((d - 0.006) / 0.005) ** 2) + pucker * np.sin(2 * np.pi * s / 0.019 + 1.7 * np.sin(s * 31)) * np.exp(-((d - 0.008) / 0.009) ** 2)
    return h - 0.0011 * np.exp(-((d - stitch) / 0.0011) ** 2) * (0.5 + 0.5 * np.sign(np.sin(2 * np.pi * s / 0.0075) + 0.45))


def lumps(V, f, a, seed=3):
    return a * _soft.fbm(V * f, 3, seed)


ang = lambda V, cx=0.0, cz=0.0: np.arctan2(V[:, 0] - cx, V[:, 2] - cz)      # 0 是正前，左侧为正，正后是 ±pi


# ===== 裤腿（左腿坐标；右腿是镜像摆放，另给褶子种子）=====
LEG_R = 0.118; LEG_P = 2 * np.pi * LEG_R


def leg_uv(V):
    cx = np.interp(V[:, 1], [0.79, 0.90], [0.128, 0.09]); return np.stack([ang(V, cx, 0.0) * LEG_R, V[:, 1]], 1)


BACK, OUT = np.pi * LEG_R, np.pi / 2 * LEG_R
LEG_BIG = np.concatenate([
    scatter(11, 7, (BACK - 0.11, BACK + 0.11), (0.455, 0.575), (-16, 16), (0.13, 0.24), (0.012, 0.018), (0.008, 0.013)),            # 膝窝
    scatter(12, 5, (-0.09, 0.09), (0.44, 0.50), (-22, 22), (0.10, 0.18), (0.011, 0.016), (0.005, 0.008)),                             # 膝盖下
    scatter(13, 11, (0, LEG_P), (0.375, 0.435), (-20, 20), (0.12, 0.25), (0.012, 0.018), (0.007, 0.012)),                             # 裤脚上面堆着
    scatter(14, 5, (BACK - 0.12, BACK + 0.12), (0.74, 0.80), (8, 34), (0.12, 0.20), (0.013, 0.018), (0.005, 0.009)),                  # 屁股底下
    scatter(15, 5, (-0.13, 0.03), (0.72, 0.86), (25, 60), (0.12, 0.22), (0.012, 0.017), (0.005, 0.008)),                              # 裆前面往外拉
    scatter(16, 7, (0, LEG_P), (0.58, 0.74), (35, 75), (0.14, 0.26), (0.014, 0.022), (0.003, 0.006)),
])
LEG_FINE = np.concatenate([
    scatter(21, 34, (0, LEG_P), (0.318, 0.352), (78, 102), (0.035, 0.075), (0.0055, 0.009), (0.004, 0.0075), 0.004),                  # 收口的碎褶
    scatter(22, 22, (BACK - 0.14, BACK + 0.14), (0.45, 0.60), (-35, 35), (0.05, 0.12), (0.005, 0.008), (0.002, 0.004)),
    scatter(23, 30, (0, LEG_P), (0.36, 0.46), (-40, 40), (0.05, 0.12), (0.005, 0.009), (0.002, 0.0045)),
    scatter(24, 26, (0, LEG_P), (0.52, 0.90), (15, 80), (0.06, 0.15), (0.006, 0.010), (0.0012, 0.0028)),
])
SIDE_SEAM = [(OUT, 0.31), (OUT, 1.05)]; IN_SEAM = [(-OUT, 0.31), (-OUT, 0.79)]
PATCH = [(BACK - 0.055, 0.905), (BACK - 0.052, 0.800), (BACK, 0.775), (BACK + 0.052, 0.800), (BACK + 0.055, 0.905), (BACK - 0.055, 0.905)]      # 后口袋
POCKET = [(0.055, 0.985), (0.090, 0.930), (OUT - 0.004, 0.880)]


def inside(U, box):
    q = np.asarray(box); return (U[:, 0] > q[:, 0].min()) & (U[:, 0] < q[:, 0].max()) & (U[:, 1] > q[:, 1].min()) & (U[:, 1] < q[:, 1].max())


def back_wrap(U):
    U = U.copy(); U[:, 0] = np.where(U[:, 0] < -BACK / 2, U[:, 0] + LEG_P, U[:, 0]); return U


def leg_lines(U):
    W = back_wrap(U); return [polydist(U, SIDE_SEAM, LEG_P), polydist(U, IN_SEAM, LEG_P), polydist(W, PATCH), polydist(U, POCKET)]


def leg_big(V, N):
    U = leg_uv(V); d = _creases(U, LEG_BIG, LEG_P); top = sstep(1.00, 0.955, V[:, 1]); mid = sstep(0.004, 0.03, V[:, 0]) + (V[:, 1] < 0.78)
    return (d + lumps(V, 7.0, 0.003)) * top * np.clip(mid, 0, 1), np.zeros(len(V))


def leg_fine(V, N):
    U = leg_uv(V); d = leg_big(V, N)[0]; top = sstep(1.00, 0.955, V[:, 1]) * np.clip(sstep(0.004, 0.02, V[:, 0]) + (V[:, 1] < 0.78), 0, 1); e = _creases(U, LEG_FINE, LEG_P) + lumps(V, 26.0, 0.0011, 5)
    L = leg_lines(U)
    for k, (q, s) in enumerate(L):
        e += seam(q, s)
    e += 0.0022 * inside(back_wrap(U), PATCH) * sstep(0.0, 0.004, L[2][0])
    mid = V[:, 0]; e -= 0.0025 * np.exp(-(mid / 0.004) ** 2) * (V[:, 1] > 0.80)
    return d + e * top, np.zeros(len(V))


# ===== 袖子、卷边、胳膊（胳膊坐标：+Y 沿长，+Z 背后，+X 朝外上）=====
SL_R = 0.108; SL_P = 2 * np.pi * SL_R
sl_uv = lambda V: np.stack([ang(V) * SL_R, V[:, 1]], 1)
SL_BIG = np.concatenate([
    scatter(31, 9, (0, SL_P), (0.150, 0.205), (-18, 18), (0.12, 0.26), (0.011, 0.016), (0.007, 0.012)),                                # 卷边上面堆着
    scatter(32, 7, (-SL_P * 0.45, -SL_P * 0.05), (0.03, 0.13), (-40, 25), (0.10, 0.22), (0.011, 0.016), (0.006, 0.010)),                # 胳肢窝往外拉
    scatter(33, 8, (0, SL_P), (0.02, 0.13), (50, 85), (0.10, 0.18), (0.012, 0.018), (0.003, 0.006)),
])
SL_FINE = np.concatenate([scatter(41, 30, (0, SL_P), (0.12, 0.21), (-35, 35), (0.05, 0.12), (0.005, 0.008), (0.002, 0.005)), scatter(42, 26, (0, SL_P), (-0.02, 0.14), (10, 100), (0.05, 0.13), (0.005, 0.009), (0.0012, 0.003))])
SLEEVE_SEAM = [(-SL_P / 4, -0.1), (-SL_P / 4, 0.24)]


def sleeve_big(V, N):
    k = sstep(-0.06, 0.02, V[:, 1]); return (_creases(sl_uv(V), SL_BIG, SL_P) + lumps(V, 9.0, 0.0035, 8)) * k, np.zeros(len(V))


def sleeve_fine(V, N):
    U = sl_uv(V); return sleeve_big(V, N)[0] + _creases(U, SL_FINE, SL_P) + lumps(V, 30.0, 0.0010, 9) + seam(*polydist(U, SLEEVE_SEAM, SL_P)), np.zeros(len(V))


CUFF_FOLD = np.concatenate([scatter(51, 16, (0, SL_P), (0.205, 0.265), (55, 125), (0.04, 0.08), (0.007, 0.012), (0.002, 0.0045), 0.006), scatter(52, 12, (0, SL_P), (0.21, 0.26), (-14, 14), (0.08, 0.18), (0.005, 0.008), (0.002, 0.004), 0.006)])


def cuff_big(V, N):
    a = ang(V); return 0.0045 * np.sin(3 * a + 1.0) + 0.003 * np.sin(7 * a + 2.0 + 40 * V[:, 1]) + lumps(V, 14.0, 0.003, 12), np.zeros(len(V))


def cuff_fine(V, N):
    U = sl_uv(V); y = V[:, 1] + 0.003 * np.sin(2 * U[:, 0] / SL_R) + 0.0015 * np.sin(5 * U[:, 0] / SL_R); out = np.hypot(V[:, 0], V[:, 2]) > 0.108
    d = cuff_big(V, N)[0] + _creases(U, CUFF_FOLD, SL_P) + lumps(V, 34.0, 0.0009, 13); s = U[:, 0] * 1.0
    for c in (0.2215, 0.2480):                     # 一层层卷上去的台阶
        d += np.where(out, 0.0024 * np.tanh((y - c) / 0.0016) * np.exp(-((y - c) / 0.013) ** 2), 0)
    return d + np.where(out, seam(np.abs(y - 0.2040), s, depth=0.0008, pucker=0.0009), 0), np.zeros(len(V))


def arm_big(V, N):
    """小臂的肌肉。a=0 是背后（肘尖），π/2 朝外，π 朝前。肱桡肌从肘外前侧斜到手腕背，两边各一道沟；背后伸肌、里侧屈肌各一条。"""
    a, t = ang(V), V[:, 1]; w = lambda c, s: np.exp(-((a - c + np.pi) % (2 * np.pi) - np.pi) ** 2 / (2 * s * s)); b = lambda c, s: np.exp(-((t - c) / s) ** 2); c = 2.25 - 4.0 * (t - 0.30)
    d = 0.011 * w(c, 0.36) * b(0.385, 0.075) + 0.007 * w(0.50, 0.32) * b(0.415, 0.060) + 0.009 * w(-2.0, 0.55) * b(0.390, 0.060) + 0.006 * w(0.10, 0.28) * b(0.330, 0.022)
    d -= 0.0085 * w(c + 0.78, 0.17) * b(0.405, 0.080) + 0.0065 * w(c - 0.74, 0.15) * b(0.420, 0.075) + 0.0055 * w(-0.55, 0.17) * b(0.420, 0.080)
    return d + 0.0022 * (w(np.pi - 0.22, 0.09) + w(np.pi + 0.26, 0.09)) * sstep(0.46, 0.51, t), np.zeros(len(V))


VEINS = np.concatenate([fold(0.165, 0.30, 0.235, 0.50, 0.0046, 0.0011, 0.012), fold(-0.215, 0.29, -0.195, 0.53, 0.0046, 0.0011, -0.010), fold(0.105, 0.35, 0.150, 0.53, 0.0042, 0.0010, 0.012), fold(0.198, 0.41, 0.238, 0.36, 0.0038, 0.0009, 0.004), fold(-0.205, 0.40, -0.165, 0.47, 0.0038, 0.0009, 0.005), fold(-0.10, 0.36, -0.03, 0.55, 0.0046, 0.0011, 0.012), fold(0.02, 0.40, 0.055, 0.56, 0.0044, 0.0010, -0.010), fold(-0.03, 0.44, 0.03, 0.47, 0.0038, 0.0008, 0.004), fold(-0.16, 0.33, -0.12, 0.50, 0.0044, 0.0009, 0.008), fold(0.12, 0.38, 0.09, 0.53, 0.0042, 0.0008, 0.01)])
ELBOW = np.concatenate([scatter(61, 7, (-0.03, 0.05), (0.312, 0.348), (-12, 12), (0.03, 0.06), (0.0026, 0.0038), (0.0006, 0.0011), 0.004), scatter(62, 4, (0.20, 0.27), (0.315, 0.345), (-8, 8), (0.05, 0.09), (0.0026, 0.0038), (0.0006, 0.0011), 0.004)])


def arm_fine(V, N):
    U = np.stack([ang(V) * 0.08, V[:, 1]], 1); P = 2 * np.pi * 0.08; return arm_big(V, N)[0] + 1.5 * _creases(U, VEINS, P) - 0.55 * _creases(U, ELBOW, P) + lumps(V, 22.0, 0.0009, 15) + lumps(V, 90.0, 0.0002, 16), np.zeros(len(V))


# ===== 背心（世界坐标）=====
def arm_edge(V):
    """离袖窿边多远。袖窿是顺着胳膊方向、半径 0.128 的圆柱，靠身体那头收成椭球（和 torso.sculta 的 hole 一样）。"""
    x, y, z = np.abs(V[:, 0]) - 0.250, V[:, 1] - 1.525, V[:, 2] + 0.0152; t, u = (x - y) / np.sqrt(2) - 0.060, (x + y) / np.sqrt(2)
    r, t = np.hypot(u, z), np.minimum(t, 0); q = np.sqrt((r / 0.128) ** 2 + (t / 0.090) ** 2) + 1e-9
    return np.maximum(0, (q - 1) * q / np.sqrt((r / 0.128 ** 2) ** 2 + (t / 0.090 ** 2) ** 2 + 1e-9))


neck_w = lambda y: np.interp(y, [1.400, 1.4954, 1.5855, 1.665], [0, 0.0521, 0.0956, 0.128])


def vest_edges(V):
    x, y, z = np.abs(V[:, 0]), V[:, 1], V[:, 2]; a = np.where(x > 0.13, arm_edge(V), 9.0); f = np.where(z > 0, (x - neck_w(y)) * 0.90 + np.maximum(0, 1.400 - y) * 0.4, 9.0); f = np.where((z > 0) & (y < 1.400), np.hypot(x, 1.400 - y), f)
    return np.maximum(a, 0), np.maximum(f, 0)


BACK_LINES = [[(0, 1.0), (0, 1.64)], [(0.082, 1.0), (0.088, 1.15), (0.118, 1.30), (0.170, 1.405)], [(-0.082, 1.0), (-0.088, 1.15), (-0.118, 1.30), (-0.170, 1.405)]]
FRONT_LINES = [[(0.030, 1.0), (0.030, 1.355), (0.006, 1.403)], [(0.112, 1.0), (0.116, 1.17), (0.128, 1.30)], [(-0.112, 1.0), (-0.116, 1.17), (-0.128, 1.30)]]
V_BACK = np.concatenate([
    scatter(71, 9, (-0.21, 0.21), (1.075, 1.175), (-16, 16), (0.12, 0.26), (0.011, 0.018), (0.005, 0.009)),                              # 腰上压的横褶
    fold(-0.20, 1.33, -0.07, 1.22, 0.014, 0.006, 0.01), fold(0.20, 1.33, 0.07, 1.22, 0.014, 0.006, -0.01), fold(-0.17, 1.27, -0.05, 1.17, 0.012, 0.005, 0.01), fold(0.18, 1.26, 0.05, 1.18, 0.012, 0.006, -0.012),
    fold(-0.17, 1.50, -0.04, 1.40, 0.016, 0.005, -0.012), fold(0.17, 1.49, 0.05, 1.39, 0.016, 0.005, 0.012), fold(-0.10, 1.565, 0.10, 1.560, 0.014, 0.004, -0.014)])
V_FRONT = np.concatenate([scatter(72, 6, (-0.21, 0.21), (1.075, 1.18), (-20, 20), (0.10, 0.22), (0.011, 0.017), (0.0025, 0.005)), fold(0.19, 1.36, 0.06, 1.24, 0.014, 0.005, 0.01), fold(-0.19, 1.36, -0.06, 1.25, 0.014, 0.005, -0.01), fold(0.03, 1.30, 0.13, 1.26, 0.011, 0.004), fold(0.03, 1.19, -0.12, 1.22, 0.011, 0.004)])
V_FINE = np.concatenate([scatter(73, 40, (-0.24, 0.24), (1.05, 1.24), (-30, 30), (0.04, 0.12), (0.004, 0.008), (0.0015, 0.0035)), scatter(74, 34, (-0.22, 0.22), (1.24, 1.60), (0, 180), (0.04, 0.11), (0.004, 0.008), (0.0008, 0.0020))])


def outer(V, N):
    """只雕外皮，里层不动，不然沟一深就穿帮。"""
    return sstep(-0.1, 0.2, V[:, 0] * N[:, 0] / 0.3 + (V[:, 2]) * N[:, 2] / 0.2 + 0.3 * N[:, 1])


def vest_big(V, N):
    """肩胛两块鼓、脊柱一道沟、胸肌，再加横褶。背心是皮的，褶子圆而硬。"""
    x, y, z = V.T; U = V[:, :2]; b = sstep(0.03, -0.03, z); d = b * _creases(U, V_BACK, 0.0) + (1 - b) * _creases(U, V_FRONT, 0.0); g = lambda cx, cy, sx, sy: np.exp(-((np.abs(x) - cx) / sx) ** 2 - ((y - cy) / sy) ** 2)
    d += b * (0.011 * g(0.115, 1.455, 0.060, 0.095) - 0.010 * np.exp(-(x / 0.030) ** 2) * sstep(1.02, 1.16, y) * sstep(1.62, 1.50, y) + 0.004 * g(0.055, 1.16, 0.03, 0.10)) + (1 - b) * (0.010 * g(0.115, 1.415, 0.070, 0.060) - 0.005 * g(0.10, 1.325, 0.09, 0.022))
    edge = sstep(0.0, 0.035, np.minimum(*vest_edges(V))); belt = b * sstep(0.185, 0.165, np.abs(x)) * np.exp(-((y - 1.135) / 0.026) ** 4)                         # 收腰带勒住的地方，褶子压平
    return (d * (1 - 0.8 * belt) - 0.002 * belt + lumps(V, 8.0, 0.0028, 21)) * (0.25 + 0.75 * edge) * outer(V, N), np.zeros(len(V))


def vest_lines(V):
    U = V[:, :2]; b = V[:, 2] < 0; far = np.full(len(V), 9.0); out = []
    for lines, m in ((BACK_LINES, b), (FRONT_LINES, ~b)):
        for l in lines:
            q, s = polydist(U, l); out.append((np.where(m, q, far), s))
    side = np.where(np.abs(V[:, 0]) > 0.15, np.abs(V[:, 2] + 0.012 + 0.10 * (V[:, 1] - 1.2)), far); out.append((np.where(V[:, 1] < 1.37, side, far), V[:, 1])); return out


def vest_fine(V, N):
    d = vest_big(V, N)[0] + _creases(V[:, :2], V_FINE, 0.0) + lumps(V, 28.0, 0.0012, 22); w = _soft.worley(V * 42.0, 5); d -= 0.0004 * np.clip(1 - w[:, 1] / 0.14, 0, 1) * np.clip(0.5 + 1.2 * _soft.fbm(V * 5.0, 2, 6), 0, 1)
    for q, s in vest_lines(V):
        d += seam(q, s, depth=0.0030, pucker=0.0010)
    m = V[:, 2] > 0; d += 0.0030 * m * sstep(0.031, 0.029, V[:, 0]) * sstep(-0.03, -0.02, V[:, 0]) * (V[:, 1] < 1.400)          # 门襟叠着的那层
    for e in vest_edges(V):                       # 袖窿、领口的包边：一条 11 毫米宽的滚边
        d += 0.0026 * sstep(0.0125, 0.0105, e) - 0.0024 * np.exp(-((e - 0.0125) / 0.0016) ** 2)
        s = np.arctan2(V[:, 1] - 1.47, V[:, 2]) * 0.119; d -= 0.0009 * np.exp(-((e - 0.0165) / 0.0012) ** 2) * (np.sin(2 * np.pi * s / 0.0075) > -0.4)
    return vest_big(V, N)[0] + (d - vest_big(V, N)[0]) * outer(V, N), np.zeros(len(V))


# ===== 领子、衬衫身、胸口 =====
def collar_fine(V, N):
    return lumps(V, 14.0, 0.0022, 31) + lumps(V, 45.0, 0.0008, 32), np.zeros(len(V))


def strap_fine(V, N):
    y = V[:, 1] - 1.135; o = outer(V, N); return (lumps(V, 20.0, 0.0012, 34) - 0.0009 * np.exp(-((np.abs(y) - 0.0125) / 0.0011) ** 2) * (np.sin(2 * np.pi * V[:, 0] / 0.0075) > -0.4)) * o, np.zeros(len(V))


SH = np.concatenate([scatter(81, 12, (-0.25, 0.25), (1.40, 1.60), (20, 160), (0.06, 0.14), (0.008, 0.013), (0.002, 0.005))])


def shirt_fine(V, N):
    return _creases(V[:, :2], SH, 0.0) + lumps(V, 14.0, 0.0022, 33), np.zeros(len(V))


def skin_fine(V, N):
    """锁骨、胸骨窝、胸肌中间的沟。"""
    x, y = np.abs(V[:, 0]), V[:, 1]; c = 1.560 + 0.10 * x; d = 0.008 * np.exp(-((y - c) / 0.011) ** 2) * sstep(0.012, 0.035, x) - 0.007 * np.exp(-((y - c - 0.022) / 0.014) ** 2) * sstep(0.10, 0.03, x)
    return d - 0.0022 * np.exp(-(x / 0.014) ** 2) * sstep(1.545, 1.52, y) + lumps(V, 30.0, 0.0008, 35), np.zeros(len(V))


CARVE = {"leg": (0.0042, leg_big, leg_fine), "sleeve": (0.0038, sleeve_big, sleeve_fine), "cuff": (0.0034, cuff_big, cuff_fine), "arm": (0.0036, arm_big, arm_fine), "vest": (0.0036, vest_big, vest_fine),
         "strap": (0.0035, None, strap_fine), "collar": (0.0035, None, collar_fine), "shirt": (0.006, None, shirt_fine), "chest_skin": (0.0040, None, skin_fine)}


def tuck_shirt(parts):
    """背心盖住的衬衫往里收 16 毫米，袖窿和领口边上留 2 厘米过渡。远处几级减面以后两层不会互相穿。"""
    for q in ("lo", "hi"):
        for i, (m, V, F, uv) in enumerate(parts["shirt"][q][2]):
            a, f = vest_edges(V); d = 0.016 * sstep(0.0, 0.020, np.minimum(a, f)); n = V * [1 / 0.27 ** 2, 0, 1 / 0.17 ** 2]; n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
            parts["shirt"][q][2][i] = (m, V - n * d[:, None] - np.outer(d * sstep(1.52, 1.60, V[:, 1]), [0, 1, 0]), F, uv)


def lay_collar(parts):
    """领面搭在背心上面：陷进背心的地方顶出来，里面离 5 毫米，外面离 9.5 毫米。"""
    _, V, F, _ = parts["vest"]["hi"][2][0]; N = _soft.vertex_normals(V, F); out = (N * V * [3.3, 0.6, 5.0]).sum(1) > 0; V, N = V[out], N[out]; t = cKDTree(V)
    (m, P, G, uv), = parts["collar"]["lo"][2]; M = _smooth_normals(P, G); d, k = t.query(P, k=8); n = N[k].mean(1); n /= np.linalg.norm(n, axis=1, keepdims=True); h = ((P - V[k].mean(1)) * n).sum(1)
    want = np.where((M * n).sum(1) > 0, 0.0095, 0.0050); near_vest = (d[:, 0] < 0.05) & (np.hypot(P[:, 0], P[:, 2] + 0.02) > 0.122); D = n * _even(P, np.where(near_vest, np.maximum(0, want - h), 0))[:, None]
    t = cKDTree(np.hstack([P, M * 0.06]))

    def push(Q, H):                                                    # 高低模用同一个平滑的位移场，两层才对得上，烘焙边上不花
        d, k = t.query(np.hstack([Q, _smooth_normals(Q, H) * 0.06]), k=64); w = np.exp(-(d / 0.020) ** 2) + 1e-9; return Q + (D[k] * w[..., None]).sum(1) / w.sum(1, keepdims=True)
    for q in ("lo", "hi"):
        parts["collar"][q][2][:] = [(m, push(Q, H), H, uv) for m, Q, H, uv in parts["collar"][q][2]]


def _even(P, push, r=0.022):
    """把推出去的量抹匀，领面上才不留一道道折印；只加不减。"""
    d, k = cKDTree(P).query(P, k=min(len(P), 48), distance_upper_bound=r); a = np.append(push, 0)[k]; w = np.where(np.isfinite(d), 1 - np.minimum(d, r) / r, 0); top = np.where(np.isfinite(d), a, 0).max(1)
    q = np.append(top, 0)[k]; return np.maximum(push, (q * w).sum(1) / np.maximum(w.sum(1), 1e-9))


def _smooth_normals(P, G):
    Q, H, _ = _soft.weld(P, G); return _soft.vertex_normals(Q, H)[cKDTree(Q).query(P)[1]]


def prepare(parts):
    for n, (h, big, fine) in CARVE.items():
        parts[n]["hi"][2][:] = [(m, V, F, np.zeros((len(V), 2))) for m, V, F, _ in _soft.sculpt_cached("barto", n, parts[n]["hi"][2], h, fine)]
        if big:
            emboss(parts[n], big, 1.0)
    tuck_shirt(parts); lay_collar(parts)


# ===== 遮罩 =====
near = lambda d, r=0.016: np.clip(1 - d / r, 0, 1) ** 0.8
noise = lambda P, f, s: 0.5 + 0.5 * _soft.fbm(np.ascontiguousarray(P) * f, 4, s)


class masks:
    @staticmethod
    def put(P, m, wear, edge):
        m = m.copy(); ridge = np.clip((m[:, 0] - 0.53) / 0.22, 0, 1); m[:, 2] = np.clip(wear * (0.35 + 0.9 * noise(P, 16.0, 41)) + 0.55 * ridge * noise(P, 9.0, 42), 0, 1); m[:, 3] = np.clip(edge, 0, 1); return m

    @staticmethod
    def leg(P, m):
        U = leg_uv(P); L = leg_lines(U); e = np.max([near(q) for q, _ in L], 0); knee = np.exp(-(U[:, 0] / 0.055) ** 2 - ((P[:, 1] - 0.525) / 0.065) ** 2); seat = np.exp(-((np.abs(U[:, 0]) - BACK) / 0.09) ** 2 - ((P[:, 1] - 0.83) / 0.07) ** 2)
        return masks.put(P, m, 0.95 * knee + 0.5 * seat + 0.5 * near(L[2][0], 0.01) + 0.5 * sstep(0.35, 0.32, P[:, 1]), np.maximum(e, sstep(0.345, 0.320, P[:, 1])))

    @staticmethod
    def sleeve(P, m):
        return masks.put(P, m, 0.15, near(polydist(sl_uv(P), SLEEVE_SEAM, SL_P)[0]))

    @staticmethod
    def cuff(P, m):
        return masks.put(P, m, 0.35, np.max([near(np.abs(P[:, 1] - c), 0.010) for c in (0.198, 0.2215, 0.248, 0.276)], 0))

    @staticmethod
    def vest(P, m):
        a, f = vest_edges(P); e = np.max([near(q) for q, _ in vest_lines(P)] + [near(a, 0.02), near(f, 0.02)], 0); blade = np.exp(-((np.abs(P[:, 0]) - 0.12) / 0.06) ** 2 - ((P[:, 1] - 1.46) / 0.08) ** 2); low = sstep(1.13, 1.05, P[:, 1])
        return masks.put(P, m, 0.45 * blade + 0.45 * low + 0.7 * near(np.minimum(a, f), 0.012), e)

    @staticmethod
    def strap(P, m):
        return masks.put(P, m, 0.7, near(0.0175 - np.abs(P[:, 1] - 1.135), 0.008))

    @staticmethod
    def collar(P, m):
        return masks.put(P, m, 0.10, 0.15 * np.ones(len(P)))

    @staticmethod
    def shirt(P, m):
        return masks.put(P, m, 0.1, np.zeros(len(P)))

    @staticmethod
    def arm(P, m):
        m = m.copy(); a, t = ang(P), P[:, 1]; m[:, 2] = 0; m[:, 3] = np.clip(0.85 * np.exp(-(a / 0.6) ** 2 - ((t - 0.33) / 0.035) ** 2) + 0.45 * np.exp(-((np.abs(a) - np.pi) / 0.7) ** 2 - ((t - 0.33) / 0.03) ** 2) + 0.35 * noise(P, 12.0, 45) - 0.05, 0, 1); return m

    @staticmethod
    def skin(P, m):
        m = m.copy(); m[:, 2] = 0; m[:, 3] = np.clip(0.55 * noise(P, 10.0, 46) * sstep(1.62, 1.50, P[:, 1]), 0, 1); return m
