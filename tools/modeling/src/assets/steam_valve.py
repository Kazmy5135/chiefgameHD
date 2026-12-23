"""总汽阀：∩ 形铜管加黄铜阀。原点在左腿中心的水面。手轮单独一件（wheel），引擎可以绕自己的 Y 轴转它。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import T

from ._scald_scene import shot
from ._wear import cast, hammered, worn

BODY = T(1.1, 2.1, 0)
VIEW = dict(at=(1.1, 1.2, 0), dist=8, h=2.5, fov=30, r=2.6)


def compare(k, mode=0):
    return shot(k, "steam_valve", {"阀": (1940, 780, 2260, 1080)}, mode=mode)


def measure(geo):
    P = np.concatenate([g[0] for g in geo])
    return {"手轮高": (P[:, 1].max(), 2.98, 0.03), "两腿外宽": (P[P[:, 1] < 0.4][:, 0].max(), 2.50, 0.02), "手轮径": (np.ptp(P[P[:, 1] > 2.84][:, 0]), 1.07, 0.03)}


def make():
    pl = [Place(n, bone="pipe", group="valve", tex=t, lod_max=m, uv="ring" if n == "flange_plate" else None) for n, t, m in (("half_left", 1, 9), ("half_right", 1, 9), ("wire", 1.2, 0), ("flange_plate", 1.2, 9), ("flange_bolt", 1.5, 1))]
    pl += [Place(n, BODY, "pipe", group="valve", tex=t, lod_max=m) for n, t, m in (("body", 1.2, 9), ("body_rivet", 1.5, 1), ("bonnet", 1.2, 2))]
    pl += [Place(n, bone="wheel", group="wheel", tex=1.3, touch=1.0) for n in ("stem", "wheel", "wheel_spoke")]
    wear = {"half_left": (0.030, hammered(0.24, 0.006, 0.016, 1)), "half_right": (0.030, hammered(0.24, 0.006, 0.016, 2)), "body": (0.016, cast(0.13, 0.0025, 0.007, 3)), "bonnet": (0.012, cast(0.08, 0.001, 0.003, 4)), "wheel": (0.012, cast(0.09, 0.0015, 0.004, 5)), "flange_plate": (0.014, cast(0.09, 0.0015, 0.004, 6))}
    return Asset("steam_valve", [], pl, prepare=worn(wear), layout={"pipe": [np.eye(4)], "wheel": [BODY]}, sockets={"wheel": (None, BODY @ T(0, 0.8, 0)), "steam": (None, BODY @ T(0, 0.5, 0))}, res=1024, cage=0.02, micro=0.03, lods=(0.5, 0.25, 0.12), lod_err=(0.004, 0.01, 0.025))
