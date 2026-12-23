"""吊钩。原点在挂点，往下长 1.05。socket_meat 是挂肉的地方。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import T

from ._wear import cast, worn

VIEW = dict(at=(0, -0.5, 0), dist=2.6, h=0.3, fov=30, r=0.8, ground=False)


def measure(geo):
    P = np.concatenate([g[0] for g in geo])
    return {"长": (np.ptp(P[:, 1]), 1.05, 0.05)}


def make():
    pl = [Place("hook_rod", bone="hook", group="hook"), Place("hook_eye", bone="hook", group="hook", touch=1.0), Place("hook_body", bone="hook", group="hook", tex=1.2, touch=0.6)]
    wear = {n: (0.005, cast(0.045, 0.0006, 0.0012, i)) for i, n in enumerate(("hook_rod", "hook_eye", "hook_body"))}
    return Asset("meat_hook", [], pl, prepare=worn(wear), layout={"hook": [np.eye(4)]}, res=512, sockets={"meat": (None, T(-0.02, -1.0, 0))}, cage=0.008, micro=0.012, lods=(0.5, 0.25, 0.12), lod_err=(0.002, 0.005, 0.012))
