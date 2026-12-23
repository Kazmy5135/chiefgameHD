"""过路管的管节肉：三只肉圈叠着，最底下一只还套在它的黄铜法兰里（法兰取自 passing_pipe）。"""
import numpy as np

from pipeline.xf import R, T

from ._meat import VIEW, borrow, item, put, sculpted, shot  # noqa: F401
from ._soft import fbm, folds, ridge, sstep, worley


def sculpt_ring(P, N):
    """两面是刀口：一圈圈绕着走的肌肉，夹着放射的细丝；外皮烤得起壳。"""
    r, a = np.hypot(P[:, 0], P[:, 2]), np.arctan2(P[:, 0], P[:, 2]); w = fbm(P * 14, 3, 1); face = sstep(0.4, 0.8, np.abs(N[:, 1])); skin = sstep(0.140, 0.152, r); c = worley(P * 48 + 0.6 * w[:, None], 2)
    return face * (1 - skin) * (0.0022 * folds(r * 95 + 1.0 * w, 0.4) + 0.0016 * folds(a * 9 + 2.0 * w, 0.6)) + 0.0032 * w + skin * (0.0018 * sstep(0, 0.3, c[:, 1]) - 0.0035 * ridge(fbm(np.c_[np.sin(a) * 5, np.cos(a) * 5, P[:, 1] * 8], 2, 4), 0.10)), np.zeros(len(P))


def char_ring(P, C):
    C = C.copy(); r = np.hypot(P[:, 0], P[:, 2]); C[:, 3] = sstep(0.128, 0.152, r + 0.010 * fbm(P * 18, 2, 5)); C[:, 2] = 0.30; return C


def prepare(parts):
    parts.update(borrow("meat_pipe", "passing_pipe", ("segment",), ("flange",))); sculpted("meat_pipe", parts, ring=(0.0042, sculpt_ring))


def make():
    pl = [put("flange", T(0, -0.076, 0), touch=0.4)]
    for i, M in enumerate((T(0, 0.078, 0), T(0.045, 0.142, 0.02) @ R("y", 70) @ R("x", 5), T(0.150, 0.146, 0.055) @ R("y", 60) @ R("x", 64))):
        pl.append(put("ring", M, variant=i, mask=char_ring))
    return item("meat_pipe", pl, 0.12, prepare=prepare)


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); return {"宽": (np.ptp(P[:, 0]), 0.42, 0.10), "着地": (P[:, 1].min(), 0.0, 0.012)}


def compare(k):
    shot(k, "meat_pipe")
