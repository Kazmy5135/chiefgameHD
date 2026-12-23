"""假铆钉的肉：连着帽子侧躺在地上，帽口里鼓出一口田螺似的肉（帽子取自 false_rivet）。"""
import numpy as np

from pipeline.xf import R, T

from . import false_rivet
from ._meat import VIEW, borrow, item, put, sculpted, shot  # noqa: F401
from ._soft import fbm, folds, sstep

BOWL = T(0.06, 0.161, 0) @ R("z", 62) @ R("x", 180)      # 帽沿着地侧躺着：一边看得见圆帽，一边看得见肉


def sculpt_snail(P, N):
    w = fbm(P * 16, 3, 1); t = (P[:, 1] + 0.030) / 0.172; a = np.arctan2(-P[:, 2], P[:, 0]) / (2 * np.pi); return -0.0110 * np.exp(-((((a - 2.2 * t) % 1.0) - 0.5) / 0.085) ** 2) * sstep(0.12, 0.30, t) + 0.0013 * folds(a * 26 + 1.2 * w, 0.5) * sstep(1.0, 0.7, t) + 0.0032 * w, np.zeros(len(P))


def sculpt_plug(P, N):
    w = fbm(P * 13, 3, 3); a = np.arctan2(P[:, 0], P[:, 2]); return 0.0045 * folds(a * 6.5 + 1.6 * w, 0.4) * sstep(0.04, 0.12, np.hypot(P[:, 0], P[:, 2])) + 0.0040 * w, np.zeros(len(P))


def tip(P, C):
    """尖上发黑，像田螺尾巴。"""
    C = C.copy(); C[:, 3] = sstep(0.105, 0.140, P[:, 1] + 0.02 * fbm(P * 20, 2, 5)); C[:, 2] = 0.35; return C


def edge(P, C):
    """贴着铁帽那圈烤焦了。"""
    C = C.copy(); C[:, 3] = sstep(0.125, 0.155, np.hypot(P[:, 0], P[:, 2]) + 0.02 * fbm(P * 14, 2, 6)); C[:, 2] = 0.30; return C


def unroll(V, F):
    """肉尖的展开：像把圆锥剪开摊成扇面，尖在中心，离尖多远就铺多远。埋在帽子里的平底不要。"""
    F = F[(V[F][..., 1] > V[:, 1].min() + 1e-5).any(1)]
    P = V - np.c_[0.034 * np.clip((V[:, 1] + 0.030) / 0.172, 0, 1) ** 2.2, np.zeros((len(V), 2))]      # 尖是歪的，先扶正（同 snail.sculta 的 cx）
    y = np.unique(np.round(P[:, 1], 6))[::-1]; r = np.array([np.hypot(P[:, 0], P[:, 2])[np.abs(P[:, 1] - q) < 1e-5].mean() for q in y]); far = r[0] + np.r_[0, np.cumsum(np.hypot(np.diff(y), np.diff(r)))]
    c = P[F]; mid = c.mean(1); am = np.arctan2(mid[:, 0], mid[:, 2])[:, None]; th = am + (np.arctan2(c[..., 0], c[..., 2]) - am + np.pi) % (2 * np.pi) - np.pi; at = lambda v: np.interp(-c[..., 1], -y, v); rho = at(far); ph = th * at(r) / rho
    uv = np.stack([rho * np.cos(ph), rho * np.sin(ph)], -1).reshape(-1, 2); _, i, inv = np.unique(np.c_[F.reshape(-1), np.round(uv * 1e5)], axis=0, return_index=True, return_inverse=True); return V[F.reshape(-1)[i]], inv.reshape(-1, 3), uv[i]


def prepare(parts):
    parts["snail"]["lo"][2][:] = [(m, *unroll(V, F)) for m, V, F, _ in parts["snail"]["lo"][2]]
    got = borrow("meat_rivet", "false_rivet", ("cap", "rim", "under"), ("cap", "pin_thread", "eye_corner")); false_rivet.unfold(got); parts["cap"] = got["cap"]      # 眼槽那刀接缝照它自己的补
    sculpted("meat_rivet", parts, snail=(0.0042, sculpt_snail), plug=(0.0050, sculpt_plug))


def make():
    up = BOWL @ R("x", 180)
    return item("meat_rivet", [put("cap", BOWL), put("plug", up, mask=edge), put("snail", up @ T(0, 0.028, 0), mask=tip, tex=1.3)], 0.10, prepare=prepare)


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); return {"宽": (np.ptp(P[:, 0]), 0.30, 0.04), "高": (P[:, 1].max(), 0.32, 0.03), "着地": (P[:, 1].min(), 0.0, 0.015)}


def compare(k):
    shot(k, "meat_rivet")
