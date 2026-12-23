"""沸蟹的大钳，从腕上卸下来的：钳掌、活动指、钳齿和 kettle_crab 是同一份形体，根上露着嫩肉。平躺在地上，钳口朝 +Z。"""
import numpy as np

from pipeline.xf import R, S, T

from . import _cast, kettle_crab as crab
from ._meat import VIEW, borrow, char, flesh_cut, item, put, shot  # noqa: F401

SIZE = 0.48
PALM = T(0, 0.080, -0.02) @ R("y", 180) @ R("x", -90) @ S(SIZE) @ T(0, -0.38, 0)      # 钳自己的坐标（+Y 朝钳尖，+Z 是背）-> 平躺
FINGER = PALM @ T(0.098, 0.405, 0) @ R("z", -30)


def prepare(parts):
    got = borrow("meat_claw", "kettle_crab", ("claws",), ("claw_palm", "claw_finger", "claw_tooth"))
    for n in ("claw_palm", "claw_finger"):
        got[n]["hi"][2] = _cast.carve(f"meat_claw_{n}", got[n]["hi"][2], *crab.CARVE[n])
    parts.update(got); flesh_cut("meat_claw", parts)


def make():
    pl = [put("claw_palm", PALM), put("claw_finger", FINGER), put("cut", PALM @ T(0, 0.052, 0) @ R("z", 180) @ S(0.135, 0.17, 0.118), mask=char, tex=1.3)]
    for i, y in enumerate((0.50, 0.59, 0.68)):
        pl.append(put("claw_tooth", PALM @ T(np.interp(y, [0.43, 0.49, 0.58, 0.67, 0.735], [0.030, -0.045, -0.068, -0.062, -0.044]), y, 0) @ R("z", -78 + 6 * i) @ S(1.35 - 0.2 * i), lod_max=0))
    for i, y in enumerate((0.14, 0.24, 0.34)):
        pl.append(put("claw_tooth", FINGER @ T(np.interp(y, [0.05, 0.14, 0.24, 0.34, 0.41], [-0.076, -0.042, -0.022, -0.030, -0.054]), y, 0) @ R("z", 80 + 5 * i) @ S(1.25 - 0.18 * i), lod_max=0))
    return item("meat_claw", pl, 0.08, prepare=prepare)


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); return {"长": (np.ptp(P[:, 2]), 0.38, 0.04), "着地": (P[:, 1].min(), 0.0, 0.012)}


def compare(k):
    shot(k, "meat_claw", "monster_kettle_crab.jpg", (0.05, 0.45, 0.55, 0.95))
