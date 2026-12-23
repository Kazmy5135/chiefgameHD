"""挂檐灯的灯囊，放干了水：一只瘪掉的薄囊，褶子堆在地上，颈上还勒着铁箍。"""
import numpy as np

from ._meat import VIEW, item, put, sculpted, shot, thin  # noqa: F401
from ._soft import fbm, folds, ridge, sstep


def sculpt_sac(P, N):
    """瘪囊：褶子顺着往下走，大褶里再夹细褶；皮下几根细血管。"""
    a = np.arctan2(P[:, 0], P[:, 2]); w = fbm(P * 9, 3, 1); up = sstep(0.0, 0.05, P[:, 1]); vein = ridge(fbm(P * 10 + 0.4 * w[:, None], 2, 3), 0.045) * sstep(-0.1, 0.2, fbm(P * 6, 2, 4)); gap = sstep(-0.3, 0.2, fbm(P * 7 + 3, 2, 5))
    return 0.0042 * folds(a * 24 / (2 * np.pi) + 0.9 * w, 0.4) * up * gap + 0.0050 * w + 0.0016 * vein + 0.0016 * fbm(P * 45, 2, 6), 0.1 + 0.3 * vein


def prepare(parts):
    sculpted("meat_lamp", parts, sac=(0.0040, sculpt_sac))


def make():
    return item("meat_lamp", [put("sac", mask=thin(0.85)), put("ring", touch=0.3)], 0.08, prepare=prepare)


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); return {"宽": (np.ptp(P[:, 0]), 0.36, 0.03), "高": (P[:, 1].max(), 0.214, 0.01), "着地": (P[:, 1].min(), 0.0, 0.01)}


def compare(k):
    shot(k, "meat_lamp", "monster_hanging_lamp.jpg")
