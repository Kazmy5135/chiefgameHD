"""冷链箱，巴尔托背在腰后的一只。原点在背板正中（贴腰带处），-Z 朝身体，箱子往 +Z 鼓出去 0.18。照 faction_cold_chain.jpg。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import T

from ._barto import LIGHT
from ._wear import cast, hammered, worn

VIEW = dict(at=(0, 0, 0.09), dist=1.3, h=0.35, fov=26, r=0.3, ground=False)


def make():
    P = lambda names, **k: [Place(n, np.eye(4), "box", **(dict(group="box") | k)) for n in names]
    pl = P(("tub", "lid"), touch=0.1) + P(("trim", "corner", "strap"), touch=0.4) + P(("side",), touch=0.6) + P(("latch", "foot"), touch=0.7, tex=1.2) + P(("gauge", "dial", "needle"), tex=1.5) + P(("handle", "loops"), touch=0.6)
    wear = {"tub": (0.006, hammered(0.09, 0.0004, 0.0014, 1)), "lid": (0.006, hammered(0.09, 0.0004, 0.0014, 2)), "corner": (0.005, cast(0.04, 0.0006, 0.0014, 3)), "handle": (0.004, cast(0.05, 0.0008, 0.0006, 4))}
    return Asset("cold_box", [], pl, prepare=worn(wear), layout={"box": [np.eye(4)]}, sockets={"handle": (None, T(0, 0.160, 0.09)), "frost": (None, T(0, 0.052, 0.18))}, res=1024, cage=0.006, micro=0.008, lods=(0.45, 0.2, 0.1), lod_err=(0.002, 0.005, 0.012))


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); return {"宽（带提环）": (np.ptp(P[:, 0]), 0.37, 0.02), "高（带提手）": (np.ptp(P[:, 1]), 0.297, 0.01), "厚": (P[:, 2].max(), 0.196, 0.006), "背面凸出": (-P[:, 2].min(), 0.010, 0.004)}


def compare(k):
    m = k.model("cold_box"); r = k.ref("faction_cold_chain.jpg", (0.76, 0.56, 0.94, 0.78), 800); v = k.Viewer(700, r.shape[0]); v.set(**LIGHT); g = [(m, m.geometry(0), np.eye(4))]; shot = lambda e: v.render(g, np.array(e, float), np.array([0, 0.01, 0.09]), fov=21, ground=False, shadow_r=0.5, shadow_at=(0, 0, 0))
    k.save(k.ROOT / "review/cold_box_vs_ref.jpg", k.side(k.side(r, shot((-0.62, 0.42, 1.22))), shot((0.8, 0.35, -0.95))))
