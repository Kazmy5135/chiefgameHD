"""木桶。原点在桶底中心。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R

from ._wear import cast, wood, worn

VIEW = dict(at=(0, 0.5, 0), dist=3.2, h=1.6, fov=30, r=1.0)


def measure(geo):
    P = np.concatenate([g[0] for g in geo])
    return {"高": (np.ptp(P[:, 1]), 1.0, 0.02), "腰径": (np.ptp(P[:, 0]), 0.77, 0.03)}


def make():
    pl = [Place(f"stave_{'abcbacabcacbabcacb'[i]}", R("y", 20 * i), "barrel", group="barrel") for i in range(18)]      # 桶板三种，相邻不重样
    pl += [Place(n, bone="barrel", group="barrel", tex=t, lod_max=m) for n, t, m in (("barrel_hoop", 1, 9), ("hoop_rivet", 1.5, 0), ("barrel_head", 1, 9), ("barrel_foot", 0.4, 2))]
    wear = {f"stave_{v}": (0.006, wood("y", 10 * i, 0.005)) for i, v in enumerate("abc")} | {"barrel_head": (0.007, wood("x", 40, 0.005)), "barrel_hoop": (0.008, cast(0.06, 0.0016, 0.004, 1))}
    return Asset("barrel", [], pl, prepare=worn(wear), layout={"barrel": [np.eye(4)]}, res=1024, cage=0.012, micro=0.014, lods=(0.5, 0.25, 0.1), lod_err=(0.003, 0.008, 0.02))
