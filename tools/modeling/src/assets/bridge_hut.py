"""桥边小棚（DESIGN 的 S9）：旧王那一拱旁边，后梁搁在左数第二个桥墩上，5.2 x 3，木板顶（效果图 04）。世界坐标，尺寸照灰模。"""
import numpy as np

from pipeline.assemble import Asset
from pipeline.xf import T

from ._hut import BAKE, Hut, spread

FLOOR, AT = 0.5, (-30, -56.8)
VIEW = dict(at=(-30, 1.8, -56.8), dist=14, h=4, fov=34, r=5, ground=False)


def make():
    at = T(AT[0], 0, AT[1]); pl = []; h = Hut(pl, "", 5.2, 3.0, FLOOR, 3.4, (2.6, 5.7), seed=2, pitch=0.28)
    h.deck((2.6, 1.5), band=False); h.frame(foot=0.35, shoe=False, lean=True); h.boards(8); lamp = h.lamp(2.3 + 0.38)
    return Asset("bridge_hut", [], pl, layout=spread([at], h), sockets={"lamp_1": (None, at @ lamp)}, **BAKE)


def measure(geo):
    P = np.concatenate([q[0] for q in geo])
    return {"台面": (np.median(P[np.abs(P[:, 1] - 0.5) < 0.015][:, 1]), 0.5, 0.01), "棚顶宽": (np.ptp(P[P[:, 1] > 2.9][:, 0]), 6.0, 0.15), "棚顶最高": (P[:, 1].max(), 3.98, 0.10)}


def compare(k):
    from .stone_bridge import LIGHT, SHADOW, scene
    items = scene(k) + [(k.model("bridge_hut"), np.eye(4)), (k.model("oil_lamp"), T(AT[0], 2.3, AT[1]))]
    eye, at, fov = k.cam(4); r = k.ref("concept/04.jpg", w=2720); v = k.Viewer(r.shape[1], r.shape[0], ss=1); v.set(**(LIGHT | dict(lamp=(-29.6, 2.1, -56.2))))
    im = v.render([(m, m.geometry(0), X) for m, X in items], eye, at, fov=fov, ground=False, **SHADOW); b = (slice(560, 960), slice(300, 1000))
    k.save(k.ROOT / "review/bridge_hut_vs_ref.jpg", k.side(r[b], im[b]))
