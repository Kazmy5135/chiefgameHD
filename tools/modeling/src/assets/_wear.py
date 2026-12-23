"""旧东西的磨损：木头的裂和毛茬、铜板的锤痕和磕碰、铸铁的坑。只雕高模，烘进法线；细纹、锈和颜色归材质库。

用法：Asset(..., prepare=worn({"bay_a": (0.018, wood("x"))}))，键是部件名或 inst 的共同前缀，值是（加密到的边长 米，雕刻函数）。
雕刻函数的约定和 _soft.sculpt 一样：收 (顶点, 法线)，坐标是部件自己的（Y 向上）；返回沿法线推多少米。函数上的 slack 是可以放稀的轴。
"""
import numpy as np

from ._soft import densify, fbm, sstep, vertex_normals, weld, worley

AXES = {"x": (0, 1, 2), "y": (1, 0, 2), "z": (2, 0, 1)}


def worn(rules):
    def prepare(parts):
        for name, (h, fn) in rules.items():
            hit = [n for n in parts if n == name or (n.startswith(name + "_") and n[len(name) + 1:].isdigit())]
            if not hit:
                raise KeyError(f"没有部件 {name}")
            for n in hit:
                parts[n]["hi"][2][:] = [(m, *_carve(V, F, h, fn)) for m, V, F, _ in parts[n]["hi"][2]]
    return prepare


def _carve(V, F, h, fn):
    k = np.ones(3); k[fn.slack or []] = 0.25                      # 顺纹方向细节长，三角可以拉长 4 倍
    V, F, _ = weld(V, F); V, F, _ = densify(V * k, F, np.zeros(len(F), np.int8), h); V = V / k; N = vertex_normals(V, F)
    return V + N * fn(V, N)[:, None], F, np.zeros((len(V), 1))    # 最后一项是自定义遮罩，这里不用


def radial(P):
    """放射状铺的板：顺纹是半径，横纹是弧长。"""
    r = np.hypot(P[:, 0], P[:, 2]); return np.stack([r, np.arctan2(P[:, 0], P[:, 2]) * 6.0, P[:, 1]], 1)


def arc(P):
    """弯成弧的梁：顺纹是弧长。"""
    q = radial(P); return np.stack([q[:, 1] * 1.5, q[:, 0], q[:, 2]], 1)


def slant(x, y):
    """斜着的料：顺纹方向在 XY 平面里。"""
    d = np.array([x, y, 0.0]) / np.hypot(x, y); e = np.array([-d[1], d[0], 0.0]); return lambda P: np.stack([P @ d, P @ e, P[:, 2]], 1)


def wood(along="x", seed=0, crack=0.010, ends=None, slack=None):
    """顺纹的长裂口、起伏和毛茬。along 是顺纹的轴，或把顶点换成（顺、横、横）的函数；ends 是料头离原点多远，越靠近裂得越多；slack 是函数式的料大致顺着哪个轴（"x" "y" "z"），用来省面。"""
    def fn(P, N):
        q = along(P) if callable(along) else P[:, AXES[along]]
        s = lambda a, b, o, k: fbm(q * [a, b, b], o, seed + k)
        near = 0.0 if ends is None else 0.35 * sstep(ends - 0.45, ends, np.abs(q[:, 0]))
        split = sstep(0.05, 0.30, s(0.9, 3.0, 2, 1) + near) * (1 - sstep(0.02, 0.085, np.abs(s(0.55, 9.0, 2, 2))))
        return 0.0028 * s(0.9, 5.0, 2, 3) + 0.0023 * s(1.6, 26.0, 2, 4) - crack * split
    a = slack if callable(along) else along; fn.slack = [AXES[a][0]] if a else None
    return fn


def hammered(size=0.32, amp=0.007, knocks=0.022, seed=0, shell=False):
    """手工敲的铜板：一片片浅窝，偶尔一处磕瘪。size 是一锤的大小，米；shell 给绕着原点的薄壳用，里外两面一起凹，深坑才不会把板子顶穿。"""
    def fn(P, N):
        a = worley(P / size, seed); b = worley(P / (size * 3.4), seed + 9)
        zone = 0.3 + 0.7 * sstep(-0.15, 0.3, fbm(P / (size * 4.5), 2, seed + 7))
        d = amp * zone * (sstep(0.05, 0.75, a[:, 0]) - 0.6) * (0.5 + a[:, 2]) - knocks * sstep(0.62, 0.8, b[:, 2]) * (1 - sstep(0.02, 0.17, b[:, 0])) + 0.5 * amp * fbm(P / size * 0.45, 2, seed + 5)
        return d * np.sign((N * P).sum(1)) if shell else d
    fn.slack = None
    return fn


def cast(size=0.30, amp=0.004, pits=0.016, seed=0):
    """粗铸件：皮面不平，带成片的崩坑，坑边略翻起来。"""
    def fn(P, N):
        Q = P / size; Q = Q + 0.35 * np.stack([fbm(Q * 1.7, 2, seed + 20 + k) for k in range(3)], 1)   # 先揉一下，坑才不圆
        a = worley(Q, seed); zone = sstep(-0.12, 0.22, fbm(P / (size * 4), 2, seed + 3)); r = a[:, 0] / (0.16 + 0.34 * a[:, 2]); hole = zone * sstep(0.25, 0.45, a[:, 2])
        return amp * fbm(P / size * 0.7, 3, seed + 1) - pits * hole * (0.4 + 0.6 * a[:, 2]) * (1 - sstep(0.25, 1.0, r)) + 0.18 * pits * hole * np.exp(-((r - 1.15) / 0.22) ** 2)
    fn.slack = None
    return fn
