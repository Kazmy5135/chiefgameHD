"""巴尔托的身体：躯干、衬衫、背心、裤子、露出来的胳膊。靴子、腰带、手套在 _barto_gear.py，头由 barto_head.head_parts() 给，在这里合成一只。
单位米，+Y 上，+Z 前，左侧是 +X。骨架、挂点、握姿在 _barto_rig.py。造型依据 char_barto.jpg，身高 1.95。"""
import os

import numpy as np

from assets import _barto_gear as gear, _barto_rig as rig, barto_head
from assets._barto_cloth import masks, prepare, vest_edges
from pipeline.assemble import Asset, Place
from pipeline.xf import R, S, T, apply, bone_frame

SIDES = rig.SIDES
FRONT = R("x", 0)
VIEW = dict(at=(0, 0.98, 0), dist=6.2, h=0.5, fov=21, r=1.3)
sstep = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
ARM = {s: bone_frame(rig.SHOULDER * [x, 1, 1], rig.WRIST * [x, 1, 1], (0, 0, -1)) for s, x in SIDES.items()}      # 胳膊部件的摆放：+Y 沿胳膊，+Z 背后，左边的 +X 朝外上
TRUNK = ["pelvis", "spine_1", "spine_2", "chest"]


def trunk(P):
    """躯干：竖着一节节过渡，肩头一圈跟锁骨。"""
    y, x = P[:, 1], P[:, 0]; up = [np.ones(len(P))] + [sstep(j - 0.065, j + 0.065, y) for j in (1.10, 1.24, 1.38)] + [np.zeros(len(P))]
    W = np.stack([up[i] - up[i + 1] for i in range(4)], 1); c = 0.85 * sstep(0.09, 0.235, np.abs(x)) * sstep(1.40, 1.53, y)
    return [*TRUNK, "clavicle_l", "clavicle_r"], np.concatenate([W * (1 - c)[:, None], (c * (x > 0))[:, None], (c * (x <= 0))[:, None]], 1)


def nape(P):
    """胸口往上收进脖子的那截，越靠上越跟脖子，低头时不裂。"""
    names, W = trunk(P); t = 0.5 * sstep(1.50, 1.60, P[:, 1]); return [*names, "neck"], np.concatenate([W * (1 - t)[:, None], t[:, None]], 1)


def along(s, P):
    return (P - ARM[s][:3, 3]) @ ARM[s][:3, 1]


def sleeve(s):
    def f(P):
        u = sstep(-0.075, 0.075, along(s, P)); return [f"clavicle_{s}", f"arm_{s}_upper"], np.stack([1 - u, u], 1)
    return f


def arm(s):
    def f(P):
        t = along(s, P); a, b = sstep(0.268, 0.380, t), sstep(0.37, 0.48, t)
        return [f"arm_{s}_upper", f"arm_{s}_fore", f"arm_{s}_twist"], np.stack([1 - a, a - b, b], 1)          # 靠腕一段全归扭转骨，和护腕一致
    return f


def trousers(P):
    x, y, z = P.T; w = sstep(-0.03, 0.17, 0.965 - y + 0.45 * (np.abs(x) - 0.12) + 0.10 * z); k = sstep(0.455, 0.585, y); half = 0.045 * sstep(0.74, 0.86, y) + 0.0004; l = sstep(-1, 1, x / half)
    return ["pelvis", "leg_l_thigh", "leg_r_thigh", "leg_l_shin", "leg_r_shin"], np.stack([1 - w, w * l * k, w * (1 - l) * k, w * l * (1 - k), w * (1 - l) * (1 - k)], 1)


def under_vest(p, n):
    """背心盖住的衬衫不要，袖窿和领口边上多留 3 厘米。"""
    hole = vest_edges(p)[0] < 0.045; neck = (p[:, 2] > 0) & (p[:, 1] > 1.325 + np.abs(p[:, 0]) * 1.75) | (p[:, 1] > 1.60)
    out = p[:, 0] * n[:, 0] + (p[:, 2] + 0.0) * n[:, 2] + 0.10 * n[:, 1] > 0
    slit = neck & (p[:, 2] > -0.004) & (np.abs(p[:, 0]) < 0.13)          # 领口的切面朝里，也要留，不然从领圈里能看穿
    return out & ((hole & (np.abs(p[:, 0]) > 0.14)) | neck) | slit


def compare(k):
    """和 char_barto.jpg 同一个站姿、同一个机位并排；头、锤、钩有就一起摆上。原画里右手钩、左手锤。"""
    import json
    F = lambda *a: np.linalg.multi_dot([np.eye(4), np.eye(4), *a]); g = rig.gripped(); pose = dict(g) | {"arm_l_upper": F(R("z", 24), R("x", -4)), "arm_r_upper": F(R("z", -24), R("x", -4)), "arm_l_fore": R("x", -26), "arm_r_fore": R("x", -26), **{f"arm_{s}_{b}": R("y", a) for s in "lr" for b, a in (("twist", -36), ("hand", -72))}, "clavicle_l": R("z", -5), "clavicle_r": R("z", 5),
           "leg_l_thigh": R("z", 7), "leg_r_thigh": R("z", -9), "leg_l_boot": R("z", 10), "leg_r_boot": R("z", -10)}
    m = k.model("barto"); items = [(m, m.geometry(0, override=pose), np.eye(4))]; B = {b.name: b.M for b in rig.bones()}; W = {}
    for b in rig.bones():
        W[b.name] = (W[b.parent] @ np.linalg.inv(B[b.parent]) @ b.M if b.parent else b.M) @ pose.get(b.name, np.eye(4))
    if (k.ROOT / "out/barto_head/barto_head.glb").exists() and "human_skin#head" not in " ".join(p[5]["name"] for p in items[0][1]):
        h = k.model("barto_head"); items.append((h, h.geometry(0), np.eye(4)))
    for n, s in (("barto_hook", "r"), ("barto_hammer", "l")):
        if (k.ROOT / f"out/{n}/{n}.glb").exists():
            h = k.model(n); b, M = rig.sockets()[f"grip_{s}"]; items.append((h, h.geometry(0), W[b] @ np.linalg.inv(B[b]) @ M @ T(0, -0.36 if n == "barto_hammer" else 0, 0)))          # 原画里左手握在锤头跟前
    r = k.ref("char_barto.jpg", None, 1100); H, w = r.shape[:2]; v = k.Viewer(w, H); v.set(sun=(0.55, 0.75, 0.7), sun_col=(2.6, 2.4, 2.15), env=0.85, wet=0.0, exposure=1.25, bg=((0.05, 0.06, 0.07), (0.05, 0.08, 0.10))); d = 7.0; a = np.radians(4)
    span = 1.95 / ((1090 - 78) / 1152); at = (0.0, 1.95 - span * (0.5 - 78 / 1152), 0); fov = float(np.degrees(2 * np.arctan(span / 2 / d)))
    k.save(k.ROOT / "review/barto_vs_ref.jpg", k.side(r, v.render(items, (d * np.sin(a), at[1] + 0.35, d * np.cos(a)), at, fov=fov, ground=False, shadow_r=1.4)))


def vest_skin(p, n):
    """里层只留靠边一圈，露不出来的不要。"""
    a, f = vest_edges(p); return (p[:, 1] > 1.005) & ((p[:, 0] * n[:, 0] / 0.3 + p[:, 2] * n[:, 2] / 0.2 + 0.3 * n[:, 1] > -0.05) | (np.minimum(a, f) < 0.03))


def make():
    pl = []; add = lambda part, M, bone="chest", **k: pl.append(Place(part, M, bone, **k)); I = np.eye(4)
    add("vest", I, skin=trunk, group="vest", tex=1.25, mask=masks.vest, keep=vest_skin)
    add("strap", I, skin=trunk, group="strap", mask=masks.strap, lod_max=2)
    add("buckle", T(0.030, 1.135, -0.1735) @ R("x", -3), skin=trunk, group="strap", lod_max=1, touch=0.6)
    for y, z in ((1.345, 0.2080), (1.242, 0.1895), (1.140, 0.1725)):
        add("button", T(0.006, y, z) @ R("x", 90 - (6 if y > 1.2 else 3)), skin=trunk, group="strap", lod_max=1, touch=0.1, fastener=False)
    add("shirt", I, skin=trunk, group="body", keep=under_vest, mask=masks.shirt)
    add("collar", I, skin=trunk, group="collar", mask=masks.collar)
    add("chest_skin", I, skin=nape, group="body", keep=lambda p, n: ((p[:, 2] > 0.02) & (np.abs(p[:, 0]) < 0.13) & (p[:, 1] > 1.44) | (p[:, 1] > 1.545)) & (p[:, 1] < 1.622), mask=masks.skin)
    for s, x in SIDES.items():
        M = ARM[s] @ S(x, 1, 1); v = 0 if s == "l" else 1
        add("sleeve", M, skin=sleeve(s), group="sleeve", variant=v, mask=masks.sleeve); add("cuff", M, skin=sleeve(s), group="sleeve", variant=v, tex=1.1, mask=masks.cuff)
        add("arm", M, skin=arm(s), group="arm", variant=v, mask=masks.arm, keep=lambda p, n, s=s: np.abs(n @ ARM[s][:3, 1]) < 0.95)
        add("leg", S(x, 1, 1), skin=trousers, group="leg", variant=v, mask=masks.leg, keep=lambda p, n: ~((np.abs(p[:, 0]) < 0.012) & (np.abs(n[:, 0]) > 0.8) & (p[:, 1] > 0.86) | (np.abs(n[:, 1]) > 0.97) & (p[:, 1] > 1.03)))
    for a in (180, 118, -118, 42, -42):                               # 皮带环
        c, q = np.sin(np.radians(a)), np.cos(np.radians(a)); x, z = 0.226 * np.sign(c) * abs(c) ** 0.85, 0.156 * np.sign(q) * abs(q) ** 0.85; n = np.degrees(np.arctan2(np.sign(c) * abs(c) ** 1.15 / 0.226, np.sign(q) * abs(q) ** 1.15 / 0.156))
        add("loop", T(x, 1.022, z) @ R("y", n), "pelvis", group="loop", lod_max=1, tex=0.8)
    body = os.environ.get("BARTO_BODY") == "1"                      # 只出身体，调形体时用，写到 out/barto_body
    bones, extra, prep = rig.bones(), ("barto",), prepare
    if not body:
        hb, hp, hprep = barto_head.head_parts(); bones, extra = bones + hb, ("barto_gear", "barto_head"); pl += gear.places() + hp

        def prep(parts):
            prepare(parts); gear.carve(parts); hprep(parts)
    grip = rig.pose(rig.gripped())
    return Asset("barto_body" if body else "barto", bones, pl, extra=extra, prepare=prep, sockets=rig.sockets(), rig_notes=rig.notes(), clips={"barto_grip": (1.0, 1, lambda t: grip)},
                 cage=0.012 if body else 0.010, micro=0.008 if body else 0.004, lods=(0.5, 0.25, 0.12), lod_err=(0.002, 0.005, 0.012))


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); w = P[np.abs(P[:, 1] - 1.02) < 0.01]
    return {"肩宽（静止时袖口外缘）": (np.ptp(P[(P[:, 1] > 1.45)][:, 0]), 0.96, 0.05), "腰宽（连两侧工具包）": (np.ptp(w[np.abs(w[:, 0]) < 0.3][:, 0]), 0.55, 0.04)}
