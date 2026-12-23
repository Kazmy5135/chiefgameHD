"""旧王战锚点上的钢缆：绕立式锅炉的铁底座一圈。原点在锅炉正中的水面，和 standing_boiler 同一个原点。
一圈、两圈、三圈不另出模型：把这一圈按 turns(n) 给的矩阵摆 n 次，数写在 rig.json 的 turns 里。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R, T

RING, WIRE = 3.212, 0.040       # 圈的半径（底座最粗 3.18）、钢缆半径
PARTS, STRANDS, LAY = 24, 6, 6  # 一圈几段；几股；每段拧几个股距，整数才接得上
LEVEL, GAP = 0.42, 0.086        # 第一圈离水面多高，往上每圈隔多远
VIEW = dict(at=(0, 0.5, 0), dist=13, h=3.5, fov=32, r=3.6)
ARC = 2 * np.pi / PARTS


def turns(n):
    """第 1 到 n 圈的摆法：一圈比一圈高一点，歪的方向错开，不像叠盘子。"""
    return [T(0, GAP * i, 0) @ R("y", 47 * i) @ R("x", (0.35, -0.30, 0.25)[i]) for i in range(n)]


def wrap(V):
    """直的一段弯到圈上。"""
    a = V[:, 1] * ARC; r = RING + WIRE * V[:, 0]; return np.c_[r * np.sin(a), LEVEL + WIRE * V[:, 2], r * np.cos(a)]


def prepare(parts):
    for q in ("lo", "hi"):
        out = []
        for m, V, F, uv in parts["cable"][q][2]:
            if q == "hi":                                # 六股拧在一起，股和股之间是窄沟，每股上再有细丝
                a = np.arctan2(V[:, 0], V[:, 2]); s = a / (2 * np.pi) * STRANDS + V[:, 1] * LAY; k = np.abs(np.sin(np.pi * s)); wire = np.cos(2 * np.pi * (s * 5 - V[:, 1] * LAY * 9))
                f = 0.80 + 0.22 * k ** 0.55 + 0.018 * wire * k; V = V * np.c_[f, np.ones(len(f)), f]
            out.append((m, wrap(V), F, uv))
        parts["cable"][q][2][:] = out


def make():
    ring = [R("y", 360 / PARTS * i) for i in range(PARTS)]
    return Asset("king_cable", [], [Place("cable", np.eye(4), "turn", group="turn", touch=0.5, uv="plain")], prepare=prepare, layout={"turn": ring}, sockets={"pull": (None, T(0, LEVEL, RING))},
                 rig_notes={"turns": {str(n): [np.round(M, 5).T.reshape(-1).tolist() for M in turns(n)] for n in (1, 2, 3)}}, res=512, cage=0.008, micro=0.008, lods=(0.6, 0.35, 0.2), lod_err=(0.012, 0.022, 0.04))


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); r = np.hypot(P[:, 0], P[:, 2]); return {"圈里侧（要大于底座 3.18 减去勒进去的一点）": (r.min(), 3.17, 0.02), "钢缆粗": (np.ptp(P[:, 1]), 2 * WIRE, 0.006)}


def compare(k):
    m, b = k.model("king_cable"), k.model("standing_boiler"); v = k.Viewer(700, 420); v.set(sun=(0.6, 0.5, 0.6), sun_col=(2.1, 2.1, 2.0), env=1.0, wet=0.35, exposure=1.3, bg=((0.55, 0.55, 0.54), (0.55, 0.55, 0.54))); out = None
    for n in (1, 2, 3):
        im = v.render([(b, b.geometry(0), np.eye(4)), *((m, m.geometry(0), M) for M in turns(n))], np.array([2.2, 1.7, 7.4]), np.array([0.1, 0.8, 2.6]), fov=26, ground=False, shadow_r=4, shadow_at=(0, 1, 2)); out = im if out is None else k.side(out, im)
    k.save(k.ROOT / "review/king_cable_vs_ref.jpg", out)
