"""割下来的旧王主触腕：从整条腕中段切下的 3 米，扛在肩上。肉芯、甲片、吸盘直接用 eaves_king 的，外皮和本体是同一份东西；这里只加两头的断口。
原点是压着肩膀的那一点，+Z 朝人的前面（细的一头），-Z 粗的一头垂在背后，+Y 上。
骨头 load_1 … load_6 从前到后，中间压在肩上的一段归 root；前三根从肩往前一节接一节，后三根从肩往后，都绕自己的 X 轴弯。"""
import numpy as np

from pipeline.assemble import Asset, Bone, Place
from pipeline.xf import R, S, T

from . import _soft as soft
from . import eaves_king as king
from ._meat import borrow, char, sculpt_cut
from ._soft import sstep

SIZE = 0.85                     # 比本体那条细一点：按重伤后缩水算，人才扛得住
LENGTH, FRONT = 3.0, 1.62       # 全长；肩前面那段多长
T0 = 0.50                       # 从整条腕的几成处切起（粗的一头）
T1 = T0 + LENGTH / SIZE / king.ARM_L
SEAT = (-0.155, 0.070)          # 肉相对骨头往外、往上让多少：腕加粗以后，压肩的那一面、朝脸的那一面和着地的那一面还在原来的位置
ROLL = 28                       # 背甲往颈子那边歪多少度，吸盘从外侧露出来
# 腕的坐标（+Y 朝梢，+Z 是背）-> 成品坐标
BODY = T(*SEAT, 0) @ R("z", -ROLL) @ np.array([[-1, 0, 0, 0], [0, 0, 1, 0], [0, 1, 0, FRONT - LENGTH], [0, 0, 0, 1.0]]) @ S(SIZE) @ T(0, -T0 * king.ARM_L, 0)
JOINTS = {"load_3": 0.16, "load_2": 0.62, "load_1": 1.10, "load_4": -0.16, "load_5": -0.58, "load_6": -0.98}       # 骨头的转轴在 z 几米
PARENT = {"load_3": "root", "load_2": "load_3", "load_1": "load_2", "load_4": "root", "load_5": "load_4", "load_6": "load_5"}
SOFT = 0.17                     # 转轴两边各多长一段慢慢过渡


def weights(z):
    """沿长向每一点归哪几根骨头。"""
    z = np.asarray(z, float); on = {n: sstep(p - SOFT, p + SOFT, z) if p > 0 else sstep(p + SOFT, p - SOFT, z) for n, p in JOINTS.items()}
    own = lambda n, nxt: on[n] - (on[nxt] if nxt else 0); names = ["root", *JOINTS]
    return names, np.stack([1 - on["load_3"] - on["load_4"], own("load_3", "load_2"), own("load_2", "load_1"), own("load_1", None), own("load_4", "load_5"), own("load_5", "load_6"), own("load_6", None)], -1)


def skin(at=None):
    """at 为空逐点取权重（肉）；给定时整件一组（甲片、吸盘是硬的）。"""
    return lambda P: weights(P[:, 2] if at is None else np.full(len(P), at))


# ===== 从本体借来的件 =====
def slab(prims):
    """肉芯只留 T0 到 T1 之间的一段。"""
    out = []
    for m, V, F, uv in prims:
        for at, x in ((T0, 1), (T1, -1)):
            Q, F, uv = soft.clip_x(np.c_[(V[:, 1] - at * king.ARM_L) * x, V[:, 2] * x, V[:, 0]], F, uv); V = np.c_[Q[:, 2], Q[:, 0] * x + at * king.ARM_L, Q[:, 1] * x]
        out.append((m, V, F, uv))
    return out


def prepare(parts):
    arm = borrow("king_arm_meat", "eaves_king", ("arm", "arm_plates"), ("arm_core_far", "arm_sucker", *(f"arm_plate_{c}" for c in king.PLATES)))
    for n, d in arm.items():
        d["hi"][2] = [(m, V, F, k if n in king.FLUSH else k * 0) for m, V, F, k in soft.sculpt_cached("king_arm_meat", n, d["hi"][2], *king.SCULPT[n])]
    c = arm["arm_core_far"]; c["lo"][2] = slab([(m, *king.tube_uv(V, F)) for m, V, F, _ in c["lo"][2]]); c["hi"][2] = slab(c["hi"][2]); parts.update(arm)
    parts["cut"]["hi"][2][:] = soft.sculpt_cached("king_arm_meat", "cut", parts["cut"]["hi"][2], 0.030, sculpt_cut)
    for n in list(parts):                                # 重复的甲片、吸盘只在第一次出现时带高模，其余拿低模去挡光
        f, i, prims, L = parts[n]["lo"]; parts[n + "~"] = {"lo": parts[n]["lo"], "hi": ("~" + f, i, [(m, V, F, None) for m, V, F, _ in prims], L)}


# ===== 装配 =====
def place(part, M, variant=0, at=None, **k):
    return Place(part, BODY @ M, "root", group="arm", variant=variant, skin=skin(at), tex=k.pop("tex", 1.0) * SIZE * float(np.cbrt(abs(np.linalg.det(M[:3, :3])))), **k)


def places():
    L = king.ARM_L; z = lambda s: (s / L - T0) * L * SIZE + FRONT - LENGTH; pl = [place("arm_core_far", np.eye(4), lock=king.core_lock)]; seen = set()
    for t, up in ((T0, -1), (T1, 1)):
        r = float(king.arm_r(t)); pl.append(place("cut", T(0, t * L, 0) @ (np.eye(4) if up > 0 else R("z", 180)) @ S(r), variant=up, mask=char, tex=1.6))
    for i, (t, d) in enumerate(king.PLATE_AT):
        r = float(king.arm_r(t))
        if t * L - 0.10 * d > T0 * L and t * L + 1.10 * d < T1 * L:
            q = 1.0 if i % 2 else 1.025; pl.append(place(f"arm_plate_{king.PLATES[(i * 5 + i // 6) % 6]}", T(0, t * L, 0) @ S(r * q, d, r * q), at=z(t * L + 0.45 * d)))
    for i, (t, x, r) in enumerate(king.SUCK_AT):
        if t * L - 1.05 * r > T0 * L and t * L + 1.05 * r < T1 * L:
            p, n = king.belly(t, 90 - x * 33); m = king.bone_frame([0, 0, 0], n, [0, 1, 0]); m[:3, 3] = p + [0, 0, 0]; pl.append(place("arm_sucker", m @ S(r), i % 2, at=z(t * L)))
    for q in pl:
        k = (q.part, q.variant); q.part += "~" if k in seen else ""; seen.add(k)
    return pl


DROOP = {"load_3": 9, "load_2": 15, "load_1": 20, "load_4": 12, "load_5": 14, "load_6": 14}      # 扛着时两头各垂多少度，给动作那边当起手值


def carry(t):
    """参考姿势：两头垂下来，走路时轻轻颤，越往梢越慢半拍。"""
    out = {}
    for i, (n, z) in enumerate(JOINTS.items()):
        p = PARENT[n]; k = i % 3; a = DROOP[n] + (1.0 + 0.9 * k) * np.sin(2 * np.pi * t / 1.2 - 0.7 * k); out[n] = T(0, 0, z - JOINTS.get(p, 0.0)) @ R("x", a if z > 0 else -a)
    return out


def make():
    bones = [Bone("root", None, np.eye(4)), *(Bone(n, PARENT[n], T(0, 0, z)) for n, z in JOINTS.items())]; end = lambda z, deg: T(*SEAT, z) @ R("x", deg)
    sockets = {"drip_front": ("load_1", end(FRONT + 0.02, 90) @ T(0, 0, 0)), "drip_back": ("load_6", end(FRONT - LENGTH - 0.03, -90)), "shoulder": ("root", T(0, SEAT[1] - float(king.arm_r(T0 + (LENGTH - FRONT) / SIZE / king.ARM_L)) * SIZE * 0.80, 0))}
    return Asset("king_arm_meat", bones, places(), prepare=prepare, sockets=sockets, clips={"load_carry": (1.2, 30, carry)}, rig_notes={"load": list(sorted(JOINTS)), "droop_deg": DROOP, "bend_limit": 35}, cage=0.035, micro=0.02, lods=(0.45, 0.2, 0.08), lod_err=(0.006, 0.016, 0.04))


VIEW = dict(at=(0, 0, 0), dist=6.5, h=1.4, fov=30, r=1.8, ground=False)
BUDGET_MB = 8


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); cut = np.concatenate([g[0] for g in geo if "king_cut" in g[5]["name"]]); back = cut[cut[:, 2] < 0]; front = cut[cut[:, 2] > 0]
    return {"全长": (np.ptp(P[:, 2]), 3.05, 0.05), "粗的一头宽": (np.ptp(back[:, 0]), 0.578, 0.02), "细的一头宽": (np.ptp(front[:, 0]), 0.185, 0.03)}


def compare(k):
    """上：本体立绘里那几条腕、扛着的样子；下：两头断面近看。"""
    m = k.model("king_arm_meat"); r = k.ref("monster_eaves_sovereign.jpg", (0.34, 0.40, 0.80, 0.82), 900); v = k.Viewer(900, r.shape[0]); v.set(sun=(-0.6, 0.6, -0.35), sun_col=(2.3, 2.2, 2.0), env=1.4, wet=0.4, exposure=1.35, bg=((0.27, 0.27, 0.25), (0.33, 0.33, 0.31)))
    g = m.geometry(0, "load_carry", 0.0); shot = lambda e, a, fov: v.render([(m, g, None)], np.array(e, float), np.array(a, float), fov=fov, ground=False, shadow_r=2, shadow_at=(0, 0, 0))
    k.save(k.ROOT / "review/king_arm_meat_vs_ref.jpg", np.concatenate([k.side(r, shot((-4.6, 1.2, -1.6), (0, -0.30, 0.1), 24)), k.side(shot((-0.9, -1.15, -2.5), (0, -0.50, -1.05), 26), shot((-0.9, -1.2, 2.9), (0, -0.60, 1.35), 20))], 0))
