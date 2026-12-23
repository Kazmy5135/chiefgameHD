"""把真实扫描的高度图雕进高模。图和对应几米在 scans/，来源和许可在 scans/SOURCES.md。

用法：在一个雕刻函数外面包几层扫描，再按边长加密去雕：

    skin = Scan("rusty_metal_02", 0.0012, (0.006, 0.05), where=[patches(0.35), off(edges(0.03))])
    fn = layered(cast.iron(11, 0.02, 0.009), skin, ...)
    carve(parts, {"shell_crown": (2, 0.004, fn)})

雕刻函数的约定和 _cast 一样：收 (顶点, 法线)，米；返回 (沿法线的位移 米, 标记 0-1)。
高度图先按波长滤一遍再归一，所以 amp 就是一处明显起伏的高低，和原图的明暗无关；大形始终由 Sculta 和底下那层雕刻管。
波长下限取 2 到 3 个贴图像素，再细烘不出来，只会变成噪点。
"""
import functools
import json
import zlib
from dataclasses import dataclass

import cv2
import numpy as np
from numba import njit, prange
from scipy.spatial import cKDTree

from pipeline.places import ROOT

from . import _soft as soft

SCANS = ROOT / "scans"
TURN = np.array([[np.cos(2.4), -np.sin(2.4)], [np.sin(2.4), np.cos(2.4)]])      # 第二份转过去的角度


# ===== 高度图 =====
@functools.lru_cache(maxsize=32)
def height(name, fine, coarse):
    """只留 fine 到 coarse 米之间的起伏；第 95 百分位归一成 1。在频域滤，四边仍然接得上。返回 (图, 每米几格)。"""
    im = cv2.imdecode(np.fromfile(SCANS / f"{name}.png", np.uint8), cv2.IMREAD_UNCHANGED)
    if im is None or im.dtype != np.uint16:
        raise ValueError(f"{name} 不是 16 位高度图")
    h = (im if im.ndim == 2 else im[:, :, 0]).astype("f4"); n = h.shape[0]; size = json.loads((SCANS / "scans.json").read_text(encoding="utf8"))[name]
    f = np.hypot(np.fft.fftfreq(n, size / n)[:, None], np.fft.rfftfreq(h.shape[1], size / n)[None]); band = np.exp(-(f * fine) ** 2) * (1 - np.exp(-(f * coarse) ** 2))
    h = np.fft.irfft2(np.fft.rfft2(h) * band, h.shape); return np.clip(h / np.percentile(np.abs(h), 95), -1.8, 1.8).astype("f4"), n / size


@njit(parallel=True, cache=True)
def _tap(h, U):
    """双线性取样，四边循环。U 的单位是格。"""
    H, W = h.shape; out = np.empty(len(U), np.float32)
    for i in prange(len(U)):
        x, y = U[i, 0], U[i, 1]; a, b = int(np.floor(x)), int(np.floor(y)); u, v = x - a, y - b; p, q, r, s = a % W, (a + 1) % W, b % H, (b + 1) % H
        out[i] = (h[r, p] * (1 - u) + h[r, q] * u) * (1 - v) + (h[s, p] * (1 - u) + h[s, q] * u) * v
    return out


def triplanar(name, P, N, band, seed=0, scale=1.0):
    """按米取样，返回约 -1..1。三个方向各投一次，按法线混；每个方向取两份错开、转过角度的，成片交替，看不出重复。scale 大于 1 是把花纹放大。"""
    h, k = height(name, band[0] / scale, band[1] / scale); g = np.random.default_rng(zlib.crc32(name.encode()) + seed); w = np.abs(N) ** 4; w /= np.linalg.norm(w, axis=1, keepdims=True); size = len(h) / k * scale
    swap = soft.sstep(-0.12, 0.12, soft.fbm(P / (0.45 * size), 2, seed + 900)); swap = np.stack([1 - swap, swap], 1) / np.hypot(1 - swap, swap)[:, None]      # 混合处不会变平
    out = np.zeros(len(P))
    for a, (u, v) in enumerate(((2, 1), (0, 2), (0, 1))):
        q = P[:, [u, v]] / scale
        for j, turn in enumerate((np.eye(2), TURN)):
            out += w[:, a] * swap[:, j] * _tap(h, (q @ turn + g.uniform(0, 9, 2)) * k)
    return out


# ===== 哪里强哪里弱：每个都是 (P, N) -> 0..1 =====
def relief(P, N, r):
    """r 米范围里是鼓还是凹：大于 0 是棱，小于 0 是窝。薄板的背面不算进来。"""
    key = np.floor(P / (r / 2.5)).astype(np.int64); _, inv = np.unique(key @ [73856093, 19349663, 83492791] + (np.abs(N).argmax(1) * 2 + (N[np.arange(len(N)), np.abs(N).argmax(1)] > 0)), return_inverse=True); cnt = np.bincount(inv)
    mean = lambda X: np.stack([np.bincount(inv, X[:, c]) for c in range(3)], 1) / cnt[:, None]; Q, M = mean(P), mean(N); M /= np.maximum(np.linalg.norm(M, axis=1, keepdims=True), 1e-9)
    tree = cKDTree(Q); d, i = tree.query(Q, k=min(32, len(Q)), distance_upper_bound=1.5 * r, workers=4); ok = np.isfinite(d); i = np.where(ok, i, 0)
    w = ok * np.exp(-(np.where(ok, d, 0) / r) ** 2 * 2) * (np.einsum("nkc,nc->nk", M[i], M) > -0.3); v = -(w * np.einsum("nkc,nc->nk", Q[i] - Q[:, None], M)).sum(1) / np.maximum(w.sum(1), 1e-9) / r
    d, i = tree.query(P, k=min(4, len(Q)), workers=4); w = 1 / (d + 0.05 * r); return (v[i] * w).sum(1) / w.sum(1)


def edges(r, lo=0.05, hi=0.22):
    return lambda P, N: soft.sstep(lo, hi, relief(P, N, r))


def hollows(r, lo=0.02, hi=0.12):
    return lambda P, N: soft.sstep(lo, hi, -relief(P, N, r))


def patches(size, share=0.5, seed=0):
    """成片出现，一片大约 size 米，盖住 share 那么多。"""
    c = 0.9 * (0.5 - share); return lambda P, N: soft.sstep(c - 0.12, c + 0.12, soft.fbm(P / size, 3, seed + 700))


def near(points, r):
    """离这些点 r 米以内，越近越强，边上不齐。铆钉周围积锈用。"""
    tree = cKDTree(points); return lambda P, N: 1 - soft.sstep(0.35, 1.0, tree.query(P, workers=4)[0] / r + 0.35 * soft.fbm(P / r * 1.3, 2, 701))


def off(mask, left=0.0):
    """反过来：mask 那里只留 left。"""
    return lambda P, N: 1 - (1 - left) * mask(P, N)


# ===== 叠层 =====
@dataclass(frozen=True)
class Scan:
    name: str                    # scans/ 里的图
    amp: float                   # 一处明显起伏高低多少米
    band: tuple                  # 只要多大的起伏：(最细, 最粗) 米
    where: tuple = ()            # 几个遮罩相乘
    dig: bool = False            # 只往下挖：砂眼、崩口
    rust: float = 0.0            # 挖下去、鼓起来的地方往 A 通道加多少积锈
    scale: float = 1.0
    seed: int = 0

    def __call__(self, P, N, seed=0):
        h = triplanar(self.name, P, N, self.band, self.seed + seed, self.scale); h = np.minimum(h + 0.35, 0) * 1.3 if self.dig else h
        w = functools.reduce(np.multiply, [m(P, N) for m in self.where], np.ones(len(P))); return self.amp * w * h, self.rust * w * soft.sstep(0.2, 1.0, np.abs(h))


def layered(base, *scans, seed=0):
    """在 base 上叠几层扫描。同一种料切出来的几块要给不同的 seed，不然每块花纹一样。"""
    def fn(P, N):
        d, t = base(P, N) if base else (np.zeros(len(P)), np.zeros(len(P)))
        for s in scans:
            a, b = s(P, N, seed); d = d + a; t = np.maximum(t, b)
        return d, t
    return fn


def centers(parts, name):
    """inst() 出来的一组小件（铆钉）的中心，部件所在的坐标。"""
    hit = [parts[n]["lo"] for n in parts if n == name or (n.startswith(name + "_") and n[len(name) + 1:].isdigit())]
    return np.array([(p[3] @ [*np.concatenate([q[1] for q in p[2]]).mean(0), 1])[:3] for p in hit])


def carve(parts, rules):
    """rules：部件名 -> (先圆滑加密几次, 再加密到边长几米, 雕刻函数)。就地换掉高模。"""
    from ._cast import refine
    for n, (times, h, fn) in rules.items():
        out = []
        for mat, V, F, _ in parts[n]["hi"][2]:
            V, F, _n = refine(V, F, times); V, F, _t = soft.densify(V, F, np.zeros(len(F), np.int8), h); N = soft.vertex_normals(V, F); d, t = fn(V, N)
            out.append((mat, V + N * d[:, None], F, np.clip(t, 0, 1)[:, None]))
        parts[n]["hi"][2][:] = out
