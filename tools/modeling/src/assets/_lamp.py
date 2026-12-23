"""油灯两种只差玻璃和罩子的材质，装配在这里共用。原点照灰模 P.lamp，在灯罩里；挂点（直铁杆下端）在它上面 LAMP_TOP。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import T

from ._scald_scene import LAMP_TOP
from ._wear import hammered, worn

VIEW = dict(at=(0, 0.10, 0), dist=2.2, h=0.3, fov=30, r=0.8, ground=False)


def measure(geo):
    P = np.concatenate([g[0] for g in geo])
    return {"罩径": (np.ptp(P[:, 0]), 0.84, 0.02), "灯底": (P[:, 1].min(), LAMP_TOP - 0.646, 0.01)}


def make(name, shade):
    parts = (("lamp_shade", 1, 9), ("lamp_cap", 1, 9), ("lamp_wing", 1.3, 1), ("lamp_top_ring", 1, 2), ("lamp_base", 1.2, 9), ("cage_ring", 1.4, 9), ("cage_bar", 1.4, 2), ("lamp_burner", 1, 1))
    pl = [Place(n, bone="lamp", group="lamp", tex=t, lod_max=m, uv="ring" if n in ("cage_ring", "lamp_top_ring") else None) for n, t, m in parts]
    # 玻璃和灯火单独成遮蔽组，不然会被护笼挡黑
    pl += [Place("lamp_glass", bone="lamp", group="glass", tex=0.8), Place("lamp_flame", bone="lamp", group="flame", tex=0.5)]
    return Asset(name, [], pl, prepare=worn({"lamp_shade": (0.012, hammered(0.10, 0.0022, 0.006, shade))}), layout={"lamp": [T(0, LAMP_TOP, 0)]}, res=1024, sockets={"light": (None, T(0, LAMP_TOP - 0.41, 0))}, cage=0.008, micro=0.012, lods=(0.5, 0.25, 0.1), lod_err=(0.002, 0.006, 0.015))
