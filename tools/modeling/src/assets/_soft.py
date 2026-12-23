"""软体共用：高模加密、噪声、皱褶和筋络的位移、触腕链的骨骼和蒙皮。湿檐旧王和接雨的都用。

用法：形体仍由 Sculta 出；这里只在高模上写细节，烘进法线和遮罩。
每个雕刻函数收 (P, N)，返回 (沿法线的位移 米, 标记 0-1)；标记烘进自定义遮罩，给引擎调颜色用。"""
from pathlib import Path

import numpy as np
from numba import njit, prange

from pipeline import mesh
from pipeline.xf import R, T, apply, bone_frame


# ===== 噪声 =====
@njit(inline="always")
def _h(i, j, k, s):
    n = (i * 73856093) ^ (j * 19349663) ^ (k * 83492791) ^ (s * 2654435761)
    n = (n ^ (n >> 13)) * 1274126177 & 0xFFFFFFFF
    n = (n ^ (n >> 16)) * 2246822519 & 0xFFFFFFFF
    return ((n ^ (n >> 15)) & 0xFFFFFF) / 16777215.0


@njit(parallel=True, cache=True)
def fbm(P, octaves=4, seed=0):
    """-1..1 的分形值噪声。P 先乘好频率，各向异性就分轴乘。"""
    out = np.empty(len(P))
    for n in prange(len(P)):
        x, y, z = P[n, 0], P[n, 1], P[n, 2]; a, s, tot = 1.0, 0.0, 0.0; x, y, z = 0.36 * x + 0.48 * y - 0.8 * z, -0.8 * x + 0.6 * y, 0.48 * x + 0.64 * y + 0.6 * z
        for o in range(octaves):
            i, j, k = int(np.floor(x)), int(np.floor(y)), int(np.floor(z)); u, v, w = x - i, y - j, z - k
            fu = u * u * u * (u * (u * 6 - 15) + 10); fv = v * v * v * (v * (v * 6 - 15) + 10); fw = w * w * w * (w * (w * 6 - 15) + 10); r = 0.0
            for c in range(8):          # 梯度噪声：没有值噪声那种横平竖直的格子感
                di, dj, dk = c & 1, (c >> 1) & 1, (c >> 2) & 1; q = _h(i + di, j + dj, k + dk, seed + o); z1 = 2 * q - 1; th = 6.2831853 * ((q * 4096.0) % 1.0); rr = np.sqrt(max(0.0, 1 - z1 * z1))
                g = rr * np.cos(th) * (u - di) + rr * np.sin(th) * (v - dj) + z1 * (w - dk)
                r += (fu if di else 1 - fu) * (fv if dj else 1 - fv) * (fw if dk else 1 - fw) * g
            s += a * 1.7 * r; tot += a; a *= 0.5
            x, y, z = 0.8 * y * 2.03 + 0.6 * z * 2.03 + 7.1, -0.8 * x * 2.03 + 0.36 * y * 2.03 - 0.48 * z * 2.03 + 3.7, -0.6 * x * 2.03 - 0.48 * y * 2.03 + 0.64 * z * 2.03 + 1.3
        out[n] = s / tot
    return out


@njit(parallel=True, cache=True)
def worley(P, seed=0):
    """(n,3)：最近种子的距离、次近减最近（格子边界处为 0）、种子的随机数。"""
    out = np.empty((len(P), 3))
    for n in prange(len(P)):
        i, j, k = int(np.floor(P[n, 0])), int(np.floor(P[n, 1])), int(np.floor(P[n, 2])); a = b = 9.0; g = 0.0
        for di in range(-1, 2):
            for dj in range(-1, 2):
                for dk in range(-1, 2):
                    x, y, z = i + di, j + dj, k + dk
                    d = np.sqrt((x + _h(x, y, z, seed) - P[n, 0]) ** 2 + (y + _h(x, y, z, seed + 1) - P[n, 1]) ** 2 + (z + _h(x, y, z, seed + 2) - P[n, 2]) ** 2)
                    if d < a:
                        b = a; a = d; g = _h(x, y, z, seed + 3)
                    elif d < b:
                        b = d
        out[n, 0] = a; out[n, 1] = b - a; out[n, 2] = g
    return out


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def ridge(x, w=1.0):
    """把 -1..1 的噪声变成细长的脊：零线处为 1，往两边落下去。"""
    return np.clip(1 - np.abs(x) / w, 0, 1) ** 2


def folds(phase, sharp=0.55):
    """皱褶剖面，周期 1：鼓包宽圆、沟窄深。返回 -1（沟底）..0。"""
    a = np.abs((phase % 1.0) - 0.5) * 2
    return -(np.clip((a - sharp) / (1 - sharp), 0, 1) ** 2)


def soft_folds(phase, p=2.0):
    """软褶，周期 1：沟底是圆的，没有尖角。p 越大沟越窄。返回 -1..0。网格边长不超过一个周期的 1/6 才不会碎成虚线。"""
    return -(0.5 + 0.5 * np.cos(2 * np.pi * phase)) ** p


# ===== 高模加密和雕刻 =====
def weld(V, F, eps=1e-6):
    i, inv = mesh.weld(V, eps); F = inv[F]
    ok = (F[:, 0] != F[:, 1]) & (F[:, 1] != F[:, 2]) & (F[:, 0] != F[:, 2])
    return V[i], F[ok], ok


def densify(V, F, tag, h, most=6):
    """长于 h 的边一分为二，直到都够短。只切长边，细长三角也不会越切越碎。"""
    for _ in range(most * 2):
        e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]); L = np.linalg.norm(V[e[:, 0]] - V[e[:, 1]], axis=1)
        if not (L > h).any():
            break
        k = np.sort(e, 1); key = k[:, 0].astype(np.int64) * len(V) + k[:, 1]; u, first, inv = np.unique(key, return_index=True, return_inverse=True)
        cut = L[first] > h; mid = np.full(len(u), -1); mid[cut] = len(V) + np.arange(cut.sum()); c = e[first[cut]]
        V = np.concatenate([V, (V[c[:, 0]] + V[c[:, 1]]) / 2]); m = mid[inv].reshape(3, -1).T; n = (m >= 0).sum(1); out, tg = [F[n == 0]], [tag[n == 0]]
        for q, rot in ((1, 1), (2, 2)):
            f, g, t = F[n == q], m[n == q], tag[n == q]; r = np.argmax(g >= 0, 1) if q == 1 else (np.argmax(g < 0, 1) + 1) % 3   # 转到固定的朝向
            I = np.arange(len(f)); f = np.stack([f[I, (r + j) % 3] for j in range(3)], 1); g = np.stack([g[I, (r + j) % 3] for j in range(3)], 1)
            if q == 1:
                out += [np.stack([f[:, 0], g[:, 0], f[:, 2]], 1), np.stack([g[:, 0], f[:, 1], f[:, 2]], 1)]; tg += [t, t]
            else:                       # 切 01、12，留 20
                out += [np.stack([g[:, 0], f[:, 1], g[:, 1]], 1), np.stack([f[:, 0], g[:, 0], g[:, 1]], 1), np.stack([f[:, 0], g[:, 1], f[:, 2]], 1)]; tg += [t, t, t]
        f, g, t = F[n == 3], m[n == 3], tag[n == 3]
        out += [np.stack([f[:, 0], g[:, 0], g[:, 2]], 1), np.stack([g[:, 0], f[:, 1], g[:, 1]], 1), np.stack([g[:, 2], g[:, 1], f[:, 2]], 1), g]; tg += [t] * 4
        F, tag = np.concatenate(out), np.concatenate(tg)
    return V, F, tag


def vertex_normals(V, F):
    n = np.zeros_like(V); fn = mesh.face_normals(V, F)
    for k in range(3):
        n += np.stack([np.bincount(F[:, k], fn[:, c], len(V)) for c in range(3)], 1)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-20)


def edge_dist(P, rim):
    """离边沿多远。rim：哪些顶点算边沿（薄板的侧壁）。"""
    from scipy.spatial import cKDTree
    return cKDTree(P[rim][::2]).query(P, workers=4)[0] if rim.any() else np.full(len(P), 9.0)


def sculpt(prims, h, fn):
    """prims：Sculta 高模的 [(材质, V, F, _)]。按 h 加密，fn 雕，返回同样格式，第 4 项换成每顶点的标记 (n,1)。"""
    out = []
    for name, V, F, _ in prims:
        V, F, _ok = weld(V, F); V, F, _t = densify(V, F, np.zeros(len(F), np.int8), h); N = vertex_normals(V, F); d, tint = fn(V, N)
        out.append((name, V + (N * d[:, None] if d.ndim == 1 else d), F, np.clip(tint, 0, 1)[:, None]))
    return out


def sculpt_cached(asset, name, prims, h, fn):
    """同 sculpt，结果存在 .cache/<资产>/sculpted：网格、边长、雕刻函数都没变就直接读。函数里用到的模块常量变了也会重算。"""
    import hashlib, inspect, pickle, sys
    from pipeline.sculta import ROOT
    mod = sys.modules[fn.__module__]; src = inspect.getsource(fn) + "".join(inspect.getsource(getattr(mod, k)) for k in sorted(set(fn.__code__.co_names)) if inspect.isfunction(getattr(mod, k, None)) and getattr(mod, k).__module__ == fn.__module__) + repr([c.cell_contents for c in fn.__closure__ or () if isinstance(c.cell_contents, (int, float))]) + repr({k: getattr(mod, k) for k in sorted(set(fn.__code__.co_names)) if isinstance(getattr(mod, k, None), (int, float, tuple, list, dict)) and k.isupper()}) + repr(h) + Path(__file__).read_text(encoding="utf8").split("# ===== 触腕链")[0]
    key = hashlib.md5(src.encode() + b"".join(p[1].tobytes() for p in prims)).hexdigest(); f = ROOT / ".cache" / asset / "sculpted" / f"{name}.pkl"; f.parent.mkdir(parents=True, exist_ok=True)
    if f.exists():
        k, out = pickle.loads(f.read_bytes())
        if k == key:
            return out
    out = [(m, V.astype("f4").astype(float), F, t.astype("f4")) for m, V, F, t in sculpt(prims, h, fn)]; f.write_bytes(pickle.dumps((key, out)))
    return out


# ===== 触腕链 =====
class Chain:
    """一条直着摆的软链：骨头首尾相接，沿局部 +Y。M 是根的世界矩阵，+Z 是背。"""

    def __init__(self, name, M, length, n, ratio, parent):
        q = ratio ** (-1 / (n - 1)); seg = q ** np.arange(n); seg *= length / seg.sum()
        self.name, self.M, self.n, self.parent, self.len = name, M, n, parent, length; self.at = np.concatenate([[0], np.cumsum(seg)])
        self.bones = [f"{name}_{i + 1:02d}" for i in range(n)]

    def frames(self):
        return [self.M @ T(0, s, 0) for s in self.at[:-1]]

    def weights(self, s):
        """沿腕位置 s（米）处的权重 (n, 骨数+1)，第 0 列是父骨骼。二次样条，弯起来没有折角。"""
        s = np.asarray(s, float); i = np.clip(np.searchsorted(self.at, s, "right") - 1, 0, self.n - 1); u = np.clip((s - self.at[i]) / (self.at[i + 1] - self.at[i]), 0, 1)
        W = np.zeros((len(s), self.n + 2)); r = np.arange(len(s)); a, b = 0.5 * (1 - u) ** 2, 0.5 * u ** 2; b = np.where(i == self.n - 1, 0, b)
        W[r, i] += a; W[r, i + 1] += 1 - a - b; W[r, i + 2] += b
        return W[:, :-1]

    def along(self, P):
        return (np.asarray(P) - self.M[:3, 3]) @ self.M[:3, 1]

    def skin(self, at=None):
        """给 Place.skin：at 为空时逐顶点取权重（肉芯）；给定时整件用同一组权重（甲片、吸盘，硬的）。"""
        names = [self.parent, *self.bones]
        return lambda P: (names, self.weights(self.along(P) if at is None else np.full(len(P), at)))

    def pose(self, bend, base=None):
        """bend：(骨数, 2) 度，绕局部 X（往背侧卷为负）和 Z。返回各骨的世界矩阵。"""
        M = self.M if base is None else base; out = []; at = 0.0
        for i, (x, z) in enumerate(bend):
            M = M @ T(0, self.at[i] - at, 0) @ R("x", x) @ R("z", z); at = self.at[i]; out.append(M)
        return out


def deform(P, names, W, world, rest):
    """线性混合蒙皮。world、rest：骨名 -> 矩阵。"""
    A = np.stack([world[n] @ np.linalg.inv(rest[n]) for n in names]); M = np.einsum("nb,bij->nij", W, A)
    return np.einsum("nij,nj->ni", M[:, :3, :3], P) + M[:, :3, 3], M[:, :3, :3]


def cavity(V, F, N, r):
    """粗略的凹处：邻居平均位置比自己高多少，r 是尺度（米）。"""
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]); e = np.concatenate([e, e[:, ::-1]]); cnt = np.maximum(np.bincount(e[:, 0], minlength=len(V)), 1)[:, None]
    avg = lambda X: np.stack([np.bincount(e[:, 0], X[e[:, 1], c], len(V)) for c in range(3)], 1) / cnt
    A = V
    for _ in range(6):
        A = avg(A)
    return np.clip(((A - V) * N).sum(1) / r, -1, 1)


# ===== 只做了半边的部件 =====
def clip_x(V, F, uv=None):
    """留下 x >= 0 的一半，跨过去的三角在 x = 0 处切开。"""
    V = V.copy(); V[np.abs(V[:, 0]) < 1e-4, 0] = 0; x = V[:, 0]; keep = (x[F] >= 0).all(1); cross = ~keep & (x[F] > 0).any(1); Vs, UVs, out = [V], [uv], [F[keep]]; n = len(V)
    for f in F[cross]:
        poly, puv = [], []
        for k in range(3):
            a, b = f[k], f[(k + 1) % 3]
            if x[a] >= 0:
                poly.append(V[a]); puv.append(None if uv is None else uv[a])
            if x[a] * x[b] < 0:
                t = x[a] / (x[a] - x[b]); p = V[a] + (V[b] - V[a]) * t; p[0] = 0; poly.append(p); puv.append(None if uv is None else uv[a] + (uv[b] - uv[a]) * t)
        m = len(poly); Vs.append(np.array(poly)); UVs.append(None if uv is None else np.array(puv)); out.append(np.array([[n, n + i, n + i + 1] for i in range(1, m - 1)])); n += m
    V = np.concatenate(Vs); F = np.concatenate(out); u, inv = np.unique(F, return_inverse=True)
    return V[u], inv.reshape(-1, 3), None if uv is None else np.concatenate(UVs)[u]


def mirror_join(prims):
    """半边镜像成整块。两半的 UV 错开，各占一份贴图，雕出来才能左右不一样。"""
    out = []
    for name, V, F, uv in prims:
        V, F, uv = clip_x(V, F, uv); n = len(V); V2 = V * [-1, 1, 1]
        out.append((name, np.concatenate([V, V2]), np.concatenate([F, F[:, ::-1] + n]), None if uv is None else np.concatenate([uv, uv + [20, 0]])))
    return out


# ===== 摆姿势 =====
def spline(pts, n=400):
    """过点的向心 Catmull-Rom，返回按弧长均匀的点。"""
    P = np.asarray(pts, float); P = np.concatenate([[2 * P[0] - P[1]], P, [2 * P[-1] - P[-2]]]); out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1:i + 3]; t0 = 0; t1, t2, t3 = np.cumsum([np.linalg.norm(b - a) ** 0.5 for a, b in ((p0, p1), (p1, p2), (p2, p3))]); t = np.linspace(t1, t2, 60, endpoint=False)[:, None]
        a1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1; a2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2; a3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
        b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2; b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3; out.append((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2)
    C = np.concatenate([*out, [P[-2]]]); s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(C, axis=0), axis=1))])
    return lambda q: np.stack([np.interp(q, s, C[:, k]) for k in range(3)], -1), s[-1]


def follow(ch, pts, dorsal=(0, 1, 0), roll=0.0, fit=True):
    """让一条链顺着曲线走。fit：曲线整体缩放到和链一样长（根不动）；"cut"：曲线比链长时不缩，链走到哪算哪。返回 (各骨世界矩阵, 每节弯了多少度)。dorsal 是根上背甲的朝向，往后平行移动，不额外扭。"""
    c, n = spline(pts); P0 = np.asarray(pts[0], float); k = ch.len / n if fit else 1.0; k = max(k, 1.0) if fit == "cut" else k; J = P0 + (c(ch.at / k) - P0) * k; z = np.asarray(dorsal, float); out = []; bend = []; prev = None
    for i in range(ch.n):
        m = bone_frame(J[i], J[i + 1], z); m = m @ R("y", roll * (i + 1) / ch.n - roll * i / ch.n if prev is not None else 0.0); m[:3, 3] = J[i] if i == 0 else out[-1][:3, 3] + out[-1][:3, 1] * (ch.at[i] - ch.at[i - 1])
        if prev is not None:
            bend.append(np.degrees(np.arccos(np.clip(prev @ m[:3, 1], -1, 1))))
        prev = m[:3, 1]; z = m[:3, 2]; out.append(m)
    return out, np.array(bend), k
