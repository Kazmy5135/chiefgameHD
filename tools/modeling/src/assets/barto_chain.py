"""铁链的一节。原点在环正中，长轴 +Y；下一节往 +Y 挪 PITCH、绕 Y 转 90 度，就能接成任意长。"""
import numpy as np

from pipeline.xf import R, T

from ._barto import VIEW as HAND, put, side_by_side, tool
from ._wear import cast, worn

PITCH = 0.056
VIEW = HAND | dict(at=(0, 0, 0), dist=0.35, h=0.08, r=0.08)


def run(n):
    """n 节接起来的矩阵。"""
    return [T(0, PITCH * i, 0) @ R("y", 90 * (i % 2)) for i in range(n)]


def make():
    pl = put(("link",), touch=0.5, grain=(0, 1, 0)) + put(("weld",), touch=0.5, lod_max=0)
    return tool("barto_chain", pl, prepare=worn({"link": (0.0012, cast(0.018, 0.0003, 0.0006, 2))}), res=512, cage=0.002, micro=0.004, lods=(0.6, 0.35, 0.2), lod_err=(0.0008, 0.002, 0.004), rig_notes={"pitch": PITCH, "twist": 90})


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); n = np.ptp(P, 0); return {"外长": (n[1], 0.0872, 0.002), "外宽": (n[0], 0.0500, 0.002), "节距（内长）": (n[1] - 4 * 0.0078, PITCH, 0.002)}


def compare(k):
    m = k.model("barto_chain"); g = m.geometry(0)
    side_by_side(k, "barto_chain", (0.10, 0.60, 0.26, 0.80), (0.15, 0.25, 1.4), (0, 0.24, 0), fov=22, w=700, items=[(m, g, X) for X in run(10)])
