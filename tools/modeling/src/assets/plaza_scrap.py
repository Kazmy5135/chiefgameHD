"""广场上的破烂：两台锈死的泵、几截断管、煤渣堆（DESIGN 2.2 F）。世界坐标；都贴着边放，中间留给废锅炉。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R, S, T

from ._pipe import Pipe, tidy

FLOOR = 0.5
PUMPS = [(30.4, 26.3, 8), (24.2, 6.4, -28)]                       # x、z、转几度；第一台在泵亭里
HEAPS = [(36.6, 24.6, 1.0, 20), (22.4, 9.6, 0.85, 140), (39.6, 8.8, 0.7, 260)]     # x、z、大小、转几度
VIEW = dict(at=(30, 1, 16), dist=34, h=16, fov=36, r=14, ground=False)


def make():
    pl = []; rng = np.random.default_rng(12); layout = {"pump": [T(x, FLOOR, z) @ R("y", a) for x, z, a in PUMPS], "heap": [T(x, FLOOR, z) @ R("y", a) @ T(0, 0, 0) for x, z, _, a in HEAPS[:1]]}
    for n, t, m in (("pump_base", 1, 9), ("pump_volute", 1, 9), ("pump_ring", 1.3, 1), ("pump_cover", 1.3, 1), ("pump_neck", 1, 9), ("pump_cylinder", 1, 9), ("pump_wheel", 1.2, 9), ("pump_axle", 1, 2), ("pump_valve", 1.5, 2)):
        pl.append(Place(n, bone="pump", group="pump", tex=t, lod_max=m))
    # 煤渣：矮坡一座一件，渣块往坡脚滚
    for i, (x, z, s, a) in enumerate(HEAPS):
        piece = f"heap_{i + 1}"; pl.append(Place("heap", S(s), piece, group=piece, tex=0.8, near_y=FLOOR)); layout[piece] = [T(x, FLOOR, z) @ R("y", a)]
        for k in range(64):
            q = 1.5 * s * np.sqrt(rng.uniform(0.0, 1)); b = rng.uniform(0, 2 * np.pi); size = rng.uniform(0.03, 0.105) * (1.15 - 0.4 * q / 1.5); y = 0.44 * s * max(0, 1 - q / (1.15 * s))
            pl.append(Place(f"lump_{'abc'[k % 3]}", T(q * np.cos(b), y + size * 0.25, q * np.sin(b)) @ R("y", rng.uniform(0, 360)) @ R("x", rng.uniform(-35, 35)) @ S(size), piece, group="lump", lod_max=2 if size > 0.07 else 1, tex=0.3))
    layout.pop("heap")
    # 断管：躺在台面上，两头断；一根带弯头，两根铸铁的带管口
    def lying(piece, x, z, a, r, kind):
        layout[piece] = [T(x, FLOOR, z) @ R("y", a)]
        put = lambda part, M, **k: pl.append(Place(part, M, piece, **({"group": piece} | k)))
        return Pipe(put, T(0, r * 1.16, 0) @ R("z", -90), r, kind)
    p = lying("pipe_1", 33.6, 5.6, 12, 0.32, "cu"); Pipe(p.put, p.M @ R("x", 180), 0.32, "cu").fitting("torn"); p.go(1.9).collar().go(1.0).turn(90).bend(90).go(0.5).fitting("torn")
    p = lying("pipe_2", 39.2, 21.4, 76, 0.20, "fe"); Pipe(p.put, p.M @ R("x", 180), 0.20, "fe").mouth(); p.go(2.2).fitting("torn")
    p = lying("pipe_3", 27.0, 5.3, -20, 0.20, "fe"); Pipe(p.put, p.M @ R("x", 180), 0.20, "fe").mouth(); p.go(1.4).fitting("torn")
    sockets = {"leak_1": (None, layout["pump"][1] @ T(-0.22, 1.52, 0))}
    return Asset("plaza_scrap", [], tidy(pl), layout=layout, sockets=sockets, cage=0.02, micro=0.03, lods=(0.45, 0.2, 0.1), lod_err=(0.006, 0.02, 0.05))


def measure(geo):
    P = np.concatenate([q[0] for q in geo]); mid = P[(np.abs(P[:, 0] - 30) < 5.6) & (np.abs(P[:, 2] - 16) < 3)]
    return {"站在台面上": (P[:, 1].min(), 0.48, 0.04), "泵高": (P[:, 1].max() - FLOOR, 1.52, 0.08), "废锅炉底下没有东西": (float(len(mid)), 0.0, 0.5)}
