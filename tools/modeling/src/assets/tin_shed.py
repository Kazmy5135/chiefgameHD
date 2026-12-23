"""腌肉棚：波纹铁皮斜顶、六根柱、木地板、木板后墙。尺寸照灰模 L.shed 和 P.shed，原点在棚中心的水面，棚口朝 +Z。

九列铁皮各是一件（roof_1 到 roof_9），引擎可以一片一片掀掉。木桶、吊钩、红灯是另外的资产，位置在 fittings()。
"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R, T, bone_frame

from ._scald_scene import shot
from ._wear import cast, wood, worn

W, D = 7.0, 4.4
PITCH = 0.24                                                   # 棚顶坡度，弧度
ROOF_Y = 3.98
under = lambda z, d=0.12: ROOF_Y - np.tan(PITCH) * (z - 0.1) - d   # 棚顶底下 d 处的高度
VIEW = dict(at=(0, 2.4, 0), dist=16, h=4, fov=34, r=5.5)


def fittings():
    """棚里挂的、摆的：资产名 -> [相对棚子的矩阵]。"""
    return {"oil_lamp_red": [T(x, 2.55, 1.0) for x in (-1.7, 1.7)], "meat_hook": [T(i * 1.1, 3.62, 0.2) @ R("y", 25 * i + 8) for i in (-1, 0, 1)],
            "barrel": [T(-2.6, 0.5, 0.6) @ R("y", 20), T(-2.0, 0.5, -0.5) @ R("y", 140), T(2.7, 0.5, 0.4) @ R("y", 250)]}


def compare(k, mode=0):
    return shot(k, "tin_shed", {"棚": (2480, 560, 2720, 1100)}, mode=mode)


def measure(geo):
    P = np.concatenate([g[0] for g in geo])
    return {"宽": (np.ptp(P[:, 0]), 7.1, 0.12), "前檐": (P[P[:, 2] > 2.9][:, 1].min(), 3.2, 0.12), "后檐": (P[:, 1].max(), 4.78, 0.15), "地板": (np.median(P[np.abs(P[:, 1] - 0.5) < 0.012][:, 1]), 0.5, 0.01)}


def make():
    pl = []

    def P(piece, names, M=np.eye(4), group="frame", **k):
        pl.extend(Place(n, M, piece, group=group, **k) for n in names)

    for v in "ab":
        P(f"floor_{v}", (f"floor_{v}",)); P(f"wall_{v}", (f"wall_{v}",), tex=0.8)
    for side in ("front", "back"):
        P(f"post_{side}", (f"post_{side}", )); P(f"post_{side}", ("shoe_up", "shoe_low"), lod_max=2); P(f"post_{side}", ("shoe_bolt",), tex=1.4, lod_max=1)
    P("beam", ("purlin",)); P("rail", ("rail_thin",)); P("joist", ("joist",), tex=0.5, lod_max=2)
    knee = lambda a, b: bone_frame((np.array(a) + b) / 2, b, (0, 0, 1))
    P("knee", ("knee",))
    P("port", ("port", "port_back"), group="port"); P("sign", ("price_board",), group="sign", lod_max=2)
    for x in (-0.36, 0.37):
        P("sign", ("price_rope",), T(x, 0, 0), group="sign", uv="rope", uv_r=0.010, lod_max=2)
    # 棚顶：一列上下两张，上张压下张；三种翘法错开用
    tins = "babcabcab"
    for i in range(9):
        P(f"roof_{i + 1}", (f"tin_{tins[i]}",), T(0, 0, 1.45), "roof", atlas="tin"); P(f"roof_{i + 1}", (f"tin_{tins[(i + 4) % 9]}",), T(0, 0.030, -1.45) @ R("x", 0.7), "roof", atlas="tin", variant=1)
        for z, y in ((1.45, 0), (-1.45, 0.030)):
            P(f"roof_{i + 1}", ("tin_nail",), T(0, y, z), "roof", atlas="tin", lod_max=0)
    X, Z = (-3.2, 0.0, 3.2), 1.9
    layout = {"floor_a": [T(-1.75, 0, 0)], "floor_b": [T(1.75, 0, 0)], "wall_a": [T(-1.75, 0, -2.06)], "wall_b": [T(1.75, 0, -2.06)], "post_front": [T(x, 0, Z) for x in X], "post_back": [T(x, 0, -Z) for x in X],
              "beam": [T(0, 3.25, Z), T(0, 4.38, -Z)], "rail": [T(0, under(z, 0.10), z) for z in (1.0, 0.2, -0.8)] + [T(0, 2.3, -1.98)], "joist": [T(0, 0, z) for z in (-1.9, 0, 1.9)], "port": [T(2.43, 0.95, -2.09) @ R("y", 180)], "sign": [T(-1.5, 3.02, Z + 0.10)]}
    y = 3.18; layout["knee"] = [knee((x + s * 0.06, y - 0.62, Z), (x + s * 0.62, y, Z)) for x, s in ((-3.2, 1), (0, -1), (0, 1), (3.2, -1))]
    layout |= {f"roof_{i + 1}": [T((i + 0.5) / 9 * W - W / 2, ROOF_Y + (i % 2) * 0.022, 0.1) @ R("x", np.degrees(PITCH))] for i in range(9)}
    sockets = {f"lamp_{i + 1}": (None, M) for i, M in enumerate(fittings()["oil_lamp_red"])} | {f"hook_{i + 1}": (None, M) for i, M in enumerate(fittings()["meat_hook"])}
    sockets |= {"port": (None, layout["port"][0] @ T(0, 0, 0.25)), "hanger_1": (None, T(-1.05, 4.4, -1.9)), "hanger_2": (None, T(1.25, 4.4, -1.9))}
    wear = {f"floor_{v}": (0.022, wood("z", 10 * i, ends=2.2)) for i, v in enumerate("ab")} | {f"wall_{v}": (0.018, wood("y", 30 + 10 * i, 0.008)) for i, v in enumerate("ab")}
    wear |= {"post_front": (0.012, wood("y", 50, ends=3.2)), "post_back": (0.014, wood("y", 60, ends=4.3)), "purlin": (0.012, wood("x", 70, ends=3.4)), "price_board": (0.008, wood("x", 80, 0.006, ends=0.45)), "shoe_up": (0.012, cast(0.10, 0.0015, 0.004, 1)), "shoe_low": (0.012, cast(0.10, 0.0015, 0.004, 2))}
    return Asset("tin_shed", [], pl, prepare=worn(wear), layout=layout, sockets=sockets, cage=0.02, micro=0.03, lods=(0.45, 0.2, 0.1), lod_err=(0.006, 0.016, 0.04))
