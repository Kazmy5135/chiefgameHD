"""大穹顶底下的圆木台，和穹顶同一个原点，叠着放。尺寸照灰模 L.dome 的 deckR、deckY，长相照效果图 01。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R, T

from ._scald_scene import shot
from ._wear import arc, radial, wood, worn

VIEW = dict(at=(0, 0.3, 0), dist=26, h=16, fov=30, r=11)
FRAMES = {"台面": (80, 960, 1240, 1110), "台边": (560, 960, 1180, 1120)}


def compare(k, mode=0):
    return shot(k, "round_deck", FRAMES, mode=mode)


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); rr = np.hypot(P[:, 0], P[:, 2])
    return {"半径（含木桩）": (rr.max(), 9.1, 0.06), "台面": (np.median(P[(rr < 8.5) & (P[:, 1] > 0.48)][:, 1]), 0.5, 0.012), "桩顶": (P[:, 1].max(), 0.665, 0.02)}


def make():
    pl = []

    def P(piece, names, **k):
        pl.extend(Place(n, bone=piece, group="deck", **k) for n in names)

    for v in "abc":
        P(f"sector_{v}", (f"planks_{v}",))
        P(f"pile_{v}", (f"rim_pile_{v}",)); P(f"pile_{v}", ("rim_shoe",)); P(f"pile_{v}", ("rim_bolt",), tex=1.5, lod_max=1)
    for v in "ab":
        P(f"rim_{v}", (f"fascia_{v}",))
    P("joist", ("joist",), tex=0.4)
    at = lambda deg, r=0.0: R("y", deg) @ T(0, 0, r)
    order = "abcacbabcbac"; piles = "abcbacacbabcabcbcaba"                       # 相邻不重样，木桩还各转一个角
    layout = {f"sector_{v}": [at(30 * i) for i, x in enumerate(order) if x == v] for v in "abc"}
    layout |= {f"pile_{v}": [at(18 * i, 8.945) @ R("y", 1.6 * ((i * 7) % 5 - 2)) for i, x in enumerate(piles) if x == v] for v in "abc"}
    layout |= {f"rim_{'ab'[v]}": [at(18 * i + 9) for i in range(20) if i % 2 == v] for v in (0, 1)} | {"joist": [at(36 * i) for i in range(10)]}
    wear = {f"planks_{v}": (0.030, wood(radial, 10 * i, slack="z")) for i, v in enumerate("abc")} | {f"rim_pile_{v}": (0.016, wood("y", 40 + 10 * i, ends=0.65)) for i, v in enumerate("abc")} | {f"fascia_{v}": (0.018, wood(arc, 80 + 10 * i, slack="x")) for i, v in enumerate("ab")}
    return Asset("round_deck", [], pl, prepare=worn(wear), layout=layout, cage=0.03, micro=0.03, lods=(0.5, 0.25, 0.12), lod_err=(0.008, 0.02, 0.05))
