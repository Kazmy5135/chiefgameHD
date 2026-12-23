"""栈道灯杆。原点在桩中心的水面，横臂朝 +X；灯是另一件 oil_lamp_red，挂在 socket_lamp。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import T

from ._scald_scene import shot
from ._wear import cast, slant, wood, worn

LAMP = T(0.90, 3.1, 0)                                       # 油灯原点
VIEW = dict(at=(0.3, 2.0, 0), dist=9, h=1, fov=34, r=3)


def compare(k, mode=0):
    return shot(k, "lamp_post", {"上": (2330, 330, 2720, 700), "下": (2400, 1000, 2720, 1420), "左边那根": (1480, 640, 1700, 1040)}, mode=mode)


def measure(geo):
    P = np.concatenate([g[0] for g in geo])
    return {"桩顶": (P[:, 1].max(), 4.10, 0.02), "臂长": (P[:, 0].max(), 0.99, 0.02)}


def make():
    pl = [Place(n, bone="post", group="post", tex=t, lod_max=m) for n, t, m in (("post", 1, 9), ("arm", 1.2, 9), ("brace", 1.2, 9), ("shoe", 1.2, 2), ("shoe_bolt", 1.5, 1), ("hang_rod", 1, 9), ("hang_nut", 1.4, 1))]
    wear = {"post": (0.012, wood("y", 5, ends=4.1)), "arm": (0.008, wood("x", 15, 0.007, ends=0.99)), "brace": (0.008, wood(slant(1.09, 1.0), 25, 0.006)), "shoe": (0.012, cast(0.10, 0.0015, 0.004))}
    return Asset("lamp_post", [], pl, prepare=worn(wear), layout={"post": [np.eye(4)]}, res=1024, sockets={"lamp": (None, LAMP)}, cage=0.035, micro=0.025, lods=(0.5, 0.25, 0.12), lod_err=(0.004, 0.01, 0.02))
