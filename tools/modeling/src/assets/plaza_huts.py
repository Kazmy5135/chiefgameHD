"""广场上的三间铁皮棚：西棚、泵亭、东棚（DESIGN 的 Sa、Sb、Sc）。世界坐标，尺寸照灰模 L.plaza.huts。

三间都会被打塌，所以柱子、梁架、每列铁皮各是一件，名字以 west_、pump_、east_ 开头。
"""
import numpy as np

from pipeline.assemble import Asset
from pipeline.xf import R, T

from ._hut import BAKE, Hut, spread
from ._scald_scene import layout

FLOOR = 0.5
STICKS = (2.0, 2.8, 3.7, 4.6)
VIEW = dict(at=(31, 1.6, 21), dist=30, h=9, fov=36, r=13, ground=False)


def mouth(h, wall, M, y):
    """一面矮挡板，过路管的管口从板上伸出来。M 把挡板的正面转向棚里。返回管口的挂点。"""
    h.put("wall", wall, M @ T(0, FLOOR, 0)); X = M @ T(0, y, 0)
    for n, m in (("port", 9), ("port_back", 9), ("port_bolt", 1)):
        h.put("wall", n, X, tex=1.3, lod_max=m)
    return X @ T(0, 0, 0.25) @ R("x", 90)


def make():
    boxes = layout()["L"]["plaza"]["huts"]; at = [T(x, 0, z) for x, z, _, _ in boxes]; pl = []; sockets = {}
    huts = [Hut(pl, n, w, d, FLOOR, y, STICKS, seed=i + 3) for i, (n, y, (_, _, w, d)) in enumerate(zip(("west", "pump", "east"), (3.65, 3.45, 3.65), boxes))]
    for h, M in zip(huts, at):
        pump = h.name == "pump"; h.frame(post="column" if pump else "post", shoe=not pump); h.cover(*{"west": (1,), "pump": (2, 0.70), "east": (2,)}[h.name]); sockets[f"lamp_{h.name}"] = (None, M @ h.lamp(2.55 + 0.38))
        if pump:
            [h.put(f"post_{i}", "column_rivet", next(p.M for p in pl if p.bone == f"pump_post_{i}" and p.part == "column"), tex=1.5, lod_max=1) for i in range(4)]
        else:                                                      # 挂檐灯倒挂的地方：中梁底下，离台面 2.8 米
            sockets[f"hanger_{h.name}"] = (None, M @ T(0.7 if h.name == "west" else 0.4, h.under(0, 0.17), 0))
    sockets["port_west"] = (None, at[0] @ mouth(huts[0], "wall_36", T(0, 0, 1.15) @ R("y", 180), 0.95))
    sockets["port_pump"] = (None, at[1] @ mouth(huts[1], "wall_28", T(1.55, 0, 0) @ R("y", -90), 0.95))
    return Asset("plaza_huts", [], pl, layout=spread(at, *huts), sockets=sockets, **BAKE)


def measure(geo):
    P = np.concatenate([q[0] for q in geo]); near = lambda x, z: P[(np.abs(P[:, 0] - x) < 3) & (np.abs(P[:, 2] - z) < 3.2)]
    return {"站在台面上": (P[:, 1].min(), 0.5, 0.01), "西棚顶宽": (np.ptp(near(21, 22)[:, 0]), 4.8, 0.15), "泵亭顶高": (near(31, 25.5)[:, 1].max(), 3.72, 0.10), "东棚顶长": (np.ptp(near(40, 14)[:, 2]), 5.9, 0.15)}
