"""闸门棚（DESIGN 的 S1）：进门第一间，6 x 5，两张铁皮上下搭着。世界坐标，尺寸照灰模 L.gate。"""
import numpy as np

from pipeline.assemble import Asset
from pipeline.xf import T

from ._hut import BAKE, Hut, spread
from ._scald_scene import layout

FLOOR = 0.5
VIEW = dict(at=(5.6, 2.2, 22), dist=17, h=5, fov=34, r=6, ground=False)


def make():
    g = layout()["L"]["gate"]; at = T(g["x"], 0, g["z"]); pl = []
    h = Hut(pl, "", g["w"], g["d"], FLOOR, FLOOR + g["h"] + 0.15, (4.6, 6.5), seed=1)
    h.deck((3.0, 2.5)); h.frame(foot=0.35, shoe=False); h.cover(rows=2); lamp = h.lamp(3.15 + 0.38)
    return Asset("gate_hut", [], pl, layout=spread([at], h), sockets={"lamp_1": (None, at @ lamp)}, **BAKE)


def measure(geo):
    P = np.concatenate([q[0] for q in geo]); roof = P[P[:, 1] > 3.9]
    return {"台面": (np.median(P[np.abs(P[:, 1] - 0.5) < 0.015][:, 1]), 0.5, 0.01), "棚顶宽": (np.ptp(roof[:, 0]), 6.8, 0.15), "棚顶正中高": (np.median(roof[np.abs(roof[:, 2] - 22) < 0.6][:, 1]), 4.07, 0.08), "桩底": (P[:, 1].min(), -0.80, 0.02)}
