"""从大穹顶通到第三座锅炉的粗管，架在三副铁架上。直接用世界坐标，原点就是灰模的原点；走向照灰模 layout.js 的 tube 和 P.trestle。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R, S, T

from ._pipe import Pipe, tidy
from ._scald_scene import layout, world

RADIUS, TILT = 0.42, 0.23                            # 管子半径；铁架顺着管子转的弧度
PATH = np.array([(-4.7, 6.2, -18.5), (-2.5, 6.9, -24), (3.2, 6.9, -45.5), (4.6, 6.9, -49)], float)
STANDS = (0.22, 0.50, 0.78)                          # 三副铁架在第二段上的位置，0 到 1
JOINTS = (0.19, 0.34, 0.59, 0.74, 1.0)               # 第二段上的接头，避开铁架
BOLTED = 3                                           # 每隔几个接头用一道带螺栓的法兰
VIEW = dict(at=(0, 3.5, -34), dist=62, h=10, fov=34, r=20, az=60)


def on(z):
    """管子中线在世界 z 处的点。"""
    return np.array([np.interp(-z, -PATH[:, 2], PATH[:, i]) for i in range(3)])


def out_of_dome():
    """管子从穹顶铜皮里钻出来的地方：穹顶是半个扁球。"""
    d = layout()["L"]["dome"]; c = world("dome")[:3, 3]; t = np.linspace(0, 1, 2000)[:, None]; P = PATH[0] + (PATH[1] - PATH[0]) * t; q = P - c
    return P[np.argmax(np.hypot(q[:, 0], q[:, 2]) ** 2 / d["R"] ** 2 + (np.maximum(q[:, 1] - d["rimY"], 0) / d["H"]) ** 2 > 1)]


def make():
    pl = []
    put = lambda part, M, **k: pl.append(Place(part, M, "main", **({"group": "main"} | k)))
    z = [-20 - 29 * t for t in STANDS]; stands = [T(on(v)[0], 0, v) @ R("y", np.degrees(TILT)) for v in z]

    def joint(p, i):
        """接头：多数是管箍，隔几个来一道法兰。"""
        if i % BOLTED:
            p.collar()
        else:
            p.fitting("flange"); p.fitting("bolt", lod_max=1)
    start = out_of_dome(); p = Pipe(put, T(*start), RADIUS, "cu"); p.to(start + (PATH[1] - start) * 0.002); p.boss().to(PATH[1]).collar()
    stops = [PATH[1] + (PATH[2] - PATH[1]) * t for t in JOINTS]
    for i, q in enumerate(stops):
        p.to(q); joint(p, i + 1)
    p.to(PATH[3]); Pipe(put, p.M @ R("z", 180), RADIUS, "cu").boss()
    for n, t, m in (("leg_left", 1, 9), ("leg_right", 1, 9), ("rung", 1, 9), ("head", 1, 9), ("saddle", 1.2, 9), ("strap", 1.4, 9), ("foot", 0.6, 0), ("bolt", 1.6, 1)):
        pl.append(Place(n, bone="stand", group="stand", atlas="iron", tex=t, lod_max=m))
    sockets = {f"leak_{i + 1}": (None, T(*(stops[k] - (0, 0.45, 0))) @ R("x", 180)) for i, k in enumerate((0, 2, 4))}
    return Asset("steam_main", [], tidy(pl), layout={"main": [np.eye(4)], "stand": stands}, sockets=sockets, res=1024, cage=0.03, micro=0.04, lods=(0.5, 0.25, 0.12), lod_err=(0.01, 0.03, 0.08))


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); m = P[np.abs(P[:, 2] + 38) < 1]
    return {"管底离水": (np.percentile(m[m[:, 1] > 6][:, 1], 1), 6.48, 0.05), "这头": (P[:, 2].min(), -49.1, 0.35), "铁架脚": (P[:, 1].min(), -0.83, 0.05)}


def compare(k):
    """机位 5（全城俯瞰）和机位 1。锅炉、桥、穹顶一起摆进去看接得上接不上。"""
    from .standing_boiler import yard
    items = [("steam_main", np.eye(4)), ("scald_dome", world("dome")), ("boiler_belly", world("belly")), ("stone_bridge", T(0, 0, layout()["L"]["bridge"]["z"]))]
    for M, pipes in yard():
        items += [("standing_boiler", M), (pipes, M)]
    ms = {n: k.model(n) for n, _ in items}; geo = {n: m.geometry(0) for n, m in ms.items()}; rows = []
    for cam, name, (x0, y0, x1, y1) in ((5, "05", (900, 60, 2200, 660)), (1, "01", (1500, 330, 2720, 900))):
        eye, at, fov = k.cam(cam); r = k.ref(f"concept/{name}.jpg", w=2720); v = k.Viewer(2720, 1530, ss=1); v.set(sun=layout()["LIGHT"]["from"], sun_col=(1.9, 1.95, 1.85), env=0.9, wet=0.4, bg=((0.42, 0.45, 0.42), (0.52, 0.56, 0.52)))
        im = v.render([(ms[n], geo[n], X) for n, X in items], eye, at, fov=fov, ground=False, shadow_r=45, shadow_at=(0, 5, -40)); rows.append(k.side(r[y0:y1, x0:x1], im[y0:y1, x0:x1]))
    w = min(q.shape[1] for q in rows); import cv2; k.save(k.ROOT / "review/steam_main_vs_ref.jpg", np.concatenate([cv2.resize(q, (w, round(q.shape[0] * w / q.shape[1]))) for q in rows]))
