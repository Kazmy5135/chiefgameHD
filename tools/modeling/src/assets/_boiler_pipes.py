"""立式锅炉外面的管子，三种接法，炉身共用 standing_boiler。原点和炉身一样：炉子正中的水面，炉口朝 +Z。

两根大的五座都有（效果图 05）：右边紫铜管从炉肩出来，左边黄铜管从炉身出来，都插进水里。
a 只有这两根；b 正面多一根黄铜水位管，左管下半截换紫铜（效果图 06）；c 左管上有手轮阀，正面右边一条旁通。
"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R, T

from ._pipe import Pipe, tidy

BIG, WATER = 0.32, -0.75                             # 大管半径；插到水下多深
RIGHT, LEFT, FRONT = 64.6, -71.6, 25.0               # 三根管在哪个方位：从炉口往右数的度数，照灰模
VIEW = dict(at=(0, 5, 0), dist=34, h=6, fov=26, r=9)

at = lambda deg, r, y: R("y", deg) @ T(0, y, r) @ R("y", -90)           # 局部 +X 朝外，+Y 朝上
out = lambda pitch: R("z", pitch - 90)                                   # 让 +Y 朝外、抬起 pitch 度


def drop(p, ys, clamp):
    """往下走，经过 ys 里的每个高度时停一下，做 clamp(p, y)，一直插进水里。"""
    y = p.M[1, 3]
    for q in ys:
        p.go(y - q); clamp(p, q); y = q
    return p.go(y - WATER)


def stay(put, deg, r):
    """黄铜管卡，用一截短管撑在炉身上。"""
    def f(p, y):
        p._clamp = Pipe(put, at(deg, 2.80, y) @ out(0), 0.14, "cu").plate().go(r - 2.80); put("br_clamp", p.M @ R("y", 90) @ np.diag([p.r, p.r, p.r, 1.0]), tex=1.2)
    return f


def make(name):
    v = name[-1]; pl = []
    put = lambda part, M, **k: pl.append(Place(part, M, "pipes", **({"group": "pipes"} | k)))
    # 右：从炉肩斜着出来，拐两次往下
    p = Pipe(put, at(RIGHT, 2.05, 10.25) @ out(60), BIG, "cu"); p.boss().go(0.70).bend(75).go(0.63).bend(75); r = np.hypot(p.M[0, 3], p.M[2, 3])
    drop(p, {"a": (7.2, 3.4), "b": (7.2, 3.4), "c": (6.3, 2.7)}[v], stay(put, RIGHT, r))
    # 左：平着出来，一个弯往下
    p = Pipe(put, at(LEFT, 2.80, 7.0) @ out(0), BIG, "br"); p.boss().go(0.68).bend(90)
    if v == "a":
        drop(p, (2.9,), lambda p, y: p.collar())
    elif v == "b":
        p.swap("cu"); drop(p, (), None)
    else:
        drop(p, (3.6,), lambda p, y: (put("br_valve", p.M @ np.diag([BIG, BIG, BIG, 1]), tex=1.2), put("br_wheel", p.M @ np.diag([BIG, BIG, BIG, 1]), tex=1.3, touch=1.0)))
    # 正面的细管
    if v == "b":
        p = Pipe(put, at(FRONT, 2.80, 7.0) @ out(0), 0.17, "br"); p.plate().go(0.24).bend(90).go(2.1).collar().go(0.42); p._add("collar", scale=1.18); p.go(0.42).collar().swap("cu").go(p.M[1, 3] - 0.80).bend(90)
        Pipe(put, at(FRONT, 3.14, 0.46) @ out(0), 0.17, "cu").plate()
    if v == "c":
        for y, turn in ((6.6, 0), (3.0, 180)):
            Pipe(put, at(FRONT, 2.80, y) @ out(0) @ R("y", turn), 0.13, "br").plate().go(0.22).bend(90)
        Pipe(put, at(FRONT, 2.80 + 0.22 + 0.26, 6.34) @ out(-90), 0.13, "br").go(1.54).collar().go(1.54)
    sockets = {"leak_1": (None, at(RIGHT, 3.0, {"c": 2.7}.get(v, 3.4)) @ out(0)), "leak_2": (None, at(LEFT, 3.6, 6.9) @ out(20))}
    return Asset(name, [], tidy(pl), layout={"pipes": [np.eye(4)]}, sockets=sockets, res=1024, cage=0.03, micro=0.04, lods=(0.5, 0.25, 0.12), lod_err=(0.02, 0.06, 0.15))


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); a = np.radians(RIGHT); side = P[:, 0] * np.sin(a) + P[:, 2] * np.cos(a)
    return {"右管外沿离炉心": (side[(np.abs(P[:, 1] - 5) < 0.5)].max(), 4.52, 0.06), "右管最高": (P[:, 1].max(), 11.5, 0.12), "插到水下": (P[:, 1].min(), WATER, 0.02)}
