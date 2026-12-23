"""倒扣铁釜棚：翘起一边的大铁锅、圆木台、两根顶桩。尺寸照灰模 L.lid，原点在圆心的水面，锅口朝 +Z 翘。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R, T

from ._scald_scene import LAMP_TOP, shot
from ._wear import arc, cast, wood, worn

POT = T(0, 2.1, 0) @ R("x", -np.degrees(0.36))                 # 锅口圆心和翘角
LAMP = T(0, 2.5, 2.0)                                         # 油灯原点
VIEW = dict(at=(0, 2.4, 0), dist=20, h=5, fov=32, r=7)


def compare(k, mode=0):
    return shot(k, "cauldron_lid", {"铁釜": (1450, 650, 2000, 1020)}, mode=mode)


def measure(geo):
    P = np.concatenate([g[0] for g in geo])
    return {"锅沿离水（前）": (P[(P[:, 2] > 4.5) & (P[:, 1] > 2)][:, 1].min(), 3.62, 0.05), "宽": (np.ptp(P[:, 0]), 10.36, 0.05), "台面": (np.percentile(P[(np.abs(P[:, 1] - 0.5) < 0.012)][:, 1], 50), 0.5, 0.01)}


def make():
    pl = []

    def P(piece, names, M=np.eye(4), group="deck", **k):
        pl.extend(Place(n, M, piece, group=group, **k) for n in names)

    P("pot", ("pot_shell",), POT, "pot", atlas="pot"); P("pot", ("pot_band", "pot_rim"), POT, "pot", atlas="pot", uv="ring"); P("pot", ("pot_bottom", "pot_handle"), POT, "pot", atlas="pot", lod_max=2); P("pot", ("pot_lug", "pot_ear", "pot_ear_bolt"), POT, "pot", atlas="pot", lod_max=1)
    P("deck", ("lid_deck", "lid_fascia"), atlas="wood"); P("deck", ("lid_joist",), atlas="wood", tex=0.4, lod_max=2)
    for v in "ab":
        P(f"prop_{v}", (f"lid_post_{v}",), atlas="wood"); P(f"prop_{v}", ("lid_shoe",), atlas="wood", lod_max=1)
    P("leg", ("lid_leg",), atlas="wood", tex=0.6)
    # 挂灯的直杆，从锅底内壁垂下来
    P("rod", ("lid_rod",), group="rod", atlas="wood")
    layout = {"pot": [np.eye(4)], "deck": [R("y", 32)], "prop_a": [T(-3.1, 0, 3.3)], "prop_b": [T(3.1, 0, 3.3)], "leg": [R("y", 36 * i + 10) @ T(0, 0, 4.7) for i in range(10)], "rod": [LAMP @ T(0, LAMP_TOP, 0)]}
    wear = {"pot_shell": (0.075, cast(0.42, 0.010, 0.034, 1)), "pot_band": (0.030, cast(0.24, 0.004, 0.012, 2)), "pot_rim": (0.030, cast(0.24, 0.005, 0.014, 3)), "pot_handle": (0.020, cast(0.14, 0.003, 0.008, 4)), "lid_deck": (0.030, wood("x", 11)), "lid_fascia": (0.030, wood(arc, 21)), "lid_post_a": (0.014, wood("y", 31, ends=3.6)), "lid_post_b": (0.014, wood("y", 41, ends=3.6))}
    return Asset("cauldron_lid", [], pl, prepare=worn(wear), layout=layout, sockets={"lamp": (None, LAMP), "steam": (None, T(0, 0.6, 3.0))}, cage=0.04, micro=0.05, lods=(0.5, 0.25, 0.1), lod_err=(0.008, 0.02, 0.05))
