"""黄铜蒸汽铆钉锤。照 char_barto.jpg；握点和朝向见 _barto.py。+Z 那头是钢面。"""
import numpy as np

from pipeline.xf import R, T

from ._barto import VIEW, grip_size, put, side_by_side, tool, wrapped  # noqa: F401
from ._wear import cast, hammered, worn

REACH = 0.60                    # 掌心到锤头中心
HEAD = T(0, REACH, 0) @ R("x", 90)      # 锤头自己的轴 +Y 转到 +Z，柄那侧朝下
FACE = 0.23                     # 锤头中心到锤面


def make():
    pl = put(("box_body", "necks", "steel_cone", "brass_cap"), HEAD) + put(("steel_face", "brass_disc"), HEAD, touch=0.8) + put(("knob_l", "knob_r", "vent"), HEAD, touch=0.5) + put(("cap_rivet",), HEAD, lod_max=1)
    pl += put(("grip", "sleeve"), grain=(0, 1, 0), uv="tube") + put(("band", "butt"), touch=0.6) + put(("band_rivet",), lod_max=0)
    wear = {"box_body": (0.005, hammered(0.050, 0.0009, 0.0022, 1)), "steel_cone": (0.005, hammered(0.045, 0.0008, 0.002, 2)), "brass_cap": (0.005, hammered(0.045, 0.0009, 0.0024, 3)),
            "steel_face": (0.005, cast(0.070, 0.0006, 0.0010, 4)), "brass_disc": (0.006, cast(0.080, 0.0005, 0.0007, 5)), "grip": (0.0022, wrapped(0.0125, 0.0030)), "sleeve": (0.004, cast(0.05, 0.0010, 0.0008, 6))}
    return tool("barto_hammer", pl, prepare=worn(wear), sockets={"head": (None, T(0, REACH, 0)), "hit": (None, T(0, REACH, FACE)), "hit_back": (None, T(0, REACH, -FACE)), "grip2": (None, T(0, -0.13, 0)), "steam": (None, T(0, REACH + 0.115, 0))})


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); y = P[:, 1]
    return {"锤头长": (np.ptp(P[:, 2]), 0.46, 0.01), "全长": (np.ptp(y), 0.973, 0.012), **grip_size(geo, 0.0486, 0.0414)}


def compare(k):
    side_by_side(k, "barto_hammer", (0.62, 0.46, 0.94, 0.70), (-1.15, 1.45, 0.45), (0, 0.50, 0), fov=22, roll=90)
