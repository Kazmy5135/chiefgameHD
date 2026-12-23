"""沸蟹的油脂囊：壳里那圈黄囊割下来的一串，薄处透光。"""
import numpy as np

from pipeline.xf import R, S, T

from ._meat import VIEW, char, flesh_cut, item, put, sculpted, settle, shot, thin  # noqa: F401
from ._soft import fbm, folds, ridge, sstep


def sculpt_fat(P, N):
    """囊皮：绷着的薄膜下面一粒粒的油，爬几根血丝，囊和囊挤在一起的地方起褶。"""
    w = fbm(P * 9, 3, 1); low = sstep(0.10, 0.03, P[:, 1]); vein = ridge(fbm(P * 11 + 0.5 * w[:, None], 2, 2), 0.05) * sstep(-0.1, 0.25, fbm(P * 7, 2, 3)); return 0.0060 * w + 0.0022 * vein + 0.0022 * fbm(P * 42, 2, 4) + 0.0030 * low * folds(np.arctan2(P[:, 0], P[:, 2]) * 7 + 2 * w, 0.4), np.zeros(len(P))


def sculpt_web(P, N):
    w = fbm(P * 8, 3, 6); a = np.arctan2(P[:, 0], P[:, 2]); return 0.0045 * folds(a * 5.5 + 1.8 * w, 0.4) + 0.0040 * w, 0.2 + 0.3 * w


def prepare(parts):
    settle(parts, "fat", "web"); sculpted("meat_fat", parts, fat=(0.0055, sculpt_fat), web=(0.006, sculpt_web)); flesh_cut("meat_fat", parts)


def make():
    pl = [put("fat", mask=thin(0.65)), put("web", tex=0.7), put("cut", T(-0.165, 0.052, 0.0) @ R("z", 72) @ S(0.050, 0.10, 0.046), mask=char)]
    return item("meat_fat", pl, 0.08, prepare=prepare)


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); return {"宽": (np.ptp(P[:, 0]), 0.41, 0.04), "高": (P[:, 1].max(), 0.19, 0.02), "着地": (P[:, 1].min(), 0.0, 0.01)}


def compare(k):
    shot(k, "meat_fat")
