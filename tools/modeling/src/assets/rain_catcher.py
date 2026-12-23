"""接雨的：部件摆放、骨骼、蒙皮、皮肤雕刻。单位米，+Y 上，+Z 前，左侧是 +X。
尺寸依据 DESIGN.md 1.4-6 和 concept/08.jpg（约 250 像素一米）；关节名字和位置照动画会话的 content/creatures/rain_catcher/blockout.json，所有骨骼静止时朝向和世界一致。"""
import numpy as np
from scipy.spatial import cKDTree

from assets import _gen_hand
from assets import _soft as soft
from assets._soft import fbm, folds, ridge, sstep, worley
from pipeline.assemble import Asset, Bone, Place
from pipeline.xf import R, S, T, apply, bone_frame

SIDES = {"l": 1, "r": -1}
HIP, KNEE, ANKLE, BALL = np.array([0.20, 1.45, 0.0]), np.array([0.22, 0.79, 0.356]), np.array([0.24, 0.10, -0.05]), np.array([0.293, 0.03, 0.165])
THIGH, SHIN = 0.75, 0.80
SHOULDER, UPPER, FORE = np.array([0.56, 2.62, 0.05]), 0.70, 0.80
WRIST = SHOULDER - [0, UPPER + FORE, 0]; ARM_UP = np.array([0, -(UPPER + FORE), 0])      # 胳膊和手是一个部件，原点在腕；加上 ARM_UP 就是以肩为原点
PIPE_BASE = np.array([-0.50, 2.53, 0.05])
PIPE = np.array([-0.64, 2.52, 0.05]); SEG = 0.26      # 鹅颈管的头一个球心；一节多长，和 pipe.sculta 一致
HOOPS = {1: 1.70, 2: 2.11, 3: 2.52}
GAUGE = np.array([0.18, 1.60, 0.508])            # 管底；图上在胸口偏左
WHEEL, WHEEL_AXIS = np.array([-0.40, 1.77, -0.335]), np.array([-0.76, 0, -0.65])
EYES = {"l1": 6, "l2": 40, "l3": 74, "r1": -28, "r2": -62, "r3": -174}      # 方位角，从正前往左量；正面看得见五只
DIGITS = {1: (0.077, -0.197, 0.235), 2: (0.027, -0.207, 0.265), 3: (-0.025, -0.202, 0.248), 4: (-0.073, -0.187, 0.200)}      # 腕局部：根的 z、y，长。和 hand.sculta 一致
GEN = _gen_hand.load("rain")                      # 图片生成的白模加工的手；缺数据时重出会报错，见 _gen_hand.require
THUMB = (np.array([-0.012, -0.075, 0.083]), np.array([-0.020, -0.169, 0.139]))                    # 腕局部：拇指根、拇指尖节
KNUCKLES = {k: (np.array([0.010, y, z]), np.array([0.012, y - 0.51 * L, z * 1.12])) for k, (z, y, L) in DIGITS.items()}      # 指根、中节
if GEN:
    THUMB = (GEN.J[4][0], GEN.J[4][1]); KNUCKLES = {k: (GEN.J[k - 1][0], GEN.J[k - 1][1]) for k in DIGITS}


def align(d):
    """把 -Y 转到 d 的最小旋转。"""
    a = np.array([0, -1.0, 0]); d = np.asarray(d, float) / np.linalg.norm(d); v = np.cross(a, d); c = a @ d; K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]]); m = np.eye(4); m[:3, :3] = np.eye(3) + K + K @ K / (1 + c)
    return m


def funnel_at(az, y, r):
    a = np.radians(az); return T(r * np.sin(a), y, r * np.cos(a)) @ R("y", az)


# ===== 骨架 =====
def skeleton():
    J = {}; B = lambda n, p, at: J.__setitem__(n, (p, np.asarray(at, float)))
    B("root", None, (0, 0, 0)); B("body", "root", (0, 1.5, 0)); B("tank", "body", (0, 1.65, 0))
    for i, y in HOOPS.items():
        B(f"hoop_{i}", "tank", (0, y, 0))
    for n, d in SWELL.items():
        B(f"swell_{n}", "tank", np.array([0, 2.11, 0]) + 0.2 * d)
    B("gauge", "tank", GAUGE); B("gauge_float", "gauge", GAUGE + [0, 0.062, 0]); B("wheel", "tank", WHEEL)
    B("neck_1", "tank", (0, 2.82, 0)); B("neck_2", "neck_1", (0, 2.96, 0)); B("neck_3", "neck_2", (0, 3.10, 0)); B("funnel", "neck_3", (0, 3.24, 0)); B("rim", "funnel", (0, 3.96, 0)); B("teeth", "funnel", (0, 3.86, 0)); B("gullet", "funnel", (0, 3.55, 0))
    for n, a in EYES.items():
        B(f"eye_{n}", "funnel", eye_frame(a)[:3, 3])
    B("pipe_base", "tank", PIPE_BASE); up = "pipe_base"
    for i in range(5):
        B(f"pipe_{i + 1}", up, PIPE - [0, SEG * i, 0]); up = f"pipe_{i + 1}"
    B("nozzle", up, PIPE - [0, 5 * SEG, 0])
    B("arm_base", "tank", (0.5, 2.62, 0.05)); B("arm_upper", "arm_base", SHOULDER); B("arm_fore", "arm_upper", SHOULDER - [0, UPPER, 0]); B("arm_palm", "arm_fore", WRIST)
    B("thumb", "arm_palm", WRIST + THUMB[0]); B("thumb_tip", "thumb", WRIST + THUMB[1])
    for k, (a, b) in KNUCKLES.items():
        B(f"digit_{k}", "arm_palm", WRIST + a); B(f"digit_{k}_tip", f"digit_{k}", WRIST + b)
    for s, x in SIDES.items():
        up = "body"
        for n, p in (("thigh", HIP), ("shin", KNEE), ("sole", ANKLE), ("foot", BALL)):
            B(f"leg_{s}_{n}", up, p * [x, 1, 1]); up = f"leg_{s}_{n}"
    return J


SWELL = {"front": np.array([0, 0, 1.0]), "back": np.array([0, 0, -1.0]), "l": np.array([1.0, 0, 0]), "r": np.array([-1.0, 0, 0])}
eye_frame = lambda az: funnel_at(az, 3.800, 0.676) @ R("x", 20)

# ===== 软皮：每种部件一个权重函数，收世界坐标（静止），返回 (骨名, 权重) =====
def line_skin(names, stops, axis=1, sign=-1):
    """沿一根轴过渡：stops 是 [(位置, 半宽)]，共 len(names)-1 个。"""
    def fn(P):
        s = P[:, axis] * sign; W = np.zeros((len(P), len(names))); left = np.ones(len(P))
        for i, (c, h) in enumerate(stops):
            t = sstep(c - h, c + h, s); W[:, i] = left * (1 - t); left = left * t
        W[:, -1] = left; return W
    return lambda P: (names, fn(P))


def leg_bend(P):
    """直着画的腿 -> 静止姿势（膝往前弯）。P 是腿局部坐标，髋在原点。返回 (世界坐标, 权重 大腿/小腿)。"""
    names = ["t", "s"]; W = line_skin(names, [(THIGH, 0.115)])(P)[1]; At = T(*HIP) @ align(KNEE - HIP); As = T(*KNEE) @ align(ANKLE - KNEE) @ T(0, THIGH, 0)
    q = W[:, :1] * apply(At, P) + W[:, 1:] * apply(As, P); e = 1 - np.abs(P[:, 1] + THIGH) / 0.13; back = np.clip(e, 0, 1) ** 2 * sstep(0.02, -0.05, P[:, 2]); return q + back[:, None] * (As[:3, :3] @ np.array([0, 0, -0.016])), W      # 膝窝补一点，免得瘪


class LegSkin:
    """掰弯以后的低模、高模都按最近的原顶点取权重。"""
    tree = W = None

    @classmethod
    def learn(cls, P, W):
        cls.tree, cls.W = cKDTree(P), W


def leg_skin(s):
    def fn(P):
        d, i = LegSkin.tree.query(P * [SIDES[s], 1, 1]); return [f"leg_{s}_thigh", f"leg_{s}_shin"], LegSkin.W[i]
    return fn


def foot_skin(s):
    def fn(P):
        q = P * [SIDES[s], 1, 1] - ANKLE; up = (KNEE - ANKLE) / np.linalg.norm(KNEE - ANKLE); a = sstep(-0.015, 0.055, q @ up) * sstep(0.10, 0.02, q[:, 2] - 0.5 * np.maximum(q[:, 1], 0)); toe = sstep(0.165, 0.215, 0.970 * q[:, 2] + 0.242 * q[:, 0]) * (1 - a); return [f"leg_{s}_shin", f"leg_{s}_sole", f"leg_{s}_foot"], np.stack([a, 1 - a - toe, toe], 1)
    return fn


def hand_skin(P):
    q = P - WRIST; names = ["arm_fore", "arm_palm", "thumb", "thumb_tip"] + [f"digit_{k}{t}" for k in DIGITS for t in ("", "_tip")]; W = np.zeros((len(P), len(names))); fore = sstep(-0.035, 0.030, q[:, 1]); y = q[:, 1]
    th = sstep(0.088, 0.106, q[:, 2] - 0.25 * np.maximum(0, -0.12 - y)) * sstep(-0.045, -0.085, y) * (q[:, 1] > -0.32); d1 = np.abs(q[:, 2] - 0.070); lim = sstep(-0.24, -0.185, y); th = np.where((y < -0.20) & (q[:, 2] < 0.122), 0, th)
    tt = sstep(-0.155, -0.185, y); W[:, 2] = th * (1 - tt); W[:, 3] = th * tt; z = np.array([DIGITS[k][0] for k in DIGITS]); near = np.abs(q[:, 2:3] / np.maximum(1, 1 + 0.24 * sstep(-0.2, -0.33, y))[:, None] - z).argmin(1)
    for j, k in enumerate(DIGITS):
        _, ry, L = DIGITS[k]; m = near == j; r = sstep(ry + 0.020, ry - 0.018, y) * m * (1 - th); t = sstep(ry - 0.51 * L + 0.015, ry - 0.51 * L - 0.015, y); W[:, 4 + 2 * j] = r * (1 - t); W[:, 5 + 2 * j] = r * t
    rest = np.clip(1 - W.sum(1), 0, 1); W[:, 0] = rest * fore; W[:, 1] = rest * (1 - fore); return names, W


_ARM = line_skin(["arm_base", "arm_upper", "arm_fore"], [(-(SHOULDER[1] - 0.01), 0.075), (-(SHOULDER[1] - UPPER), 0.085)])


def gen_skin(P):
    """生成的手：腕上 6 厘米以上按胳膊，以下照数据里的权重。中节往后两节合成一根尖节骨。"""
    na, A = _ARM(P); W = GEN.weights(P - WRIST); up = (P[:, 1] > WRIST[1] + 0.06)[:, None]; cols = [W[:, 16], W[:, 0]]; names = ["arm_fore", "arm_palm"]
    for n, b in [("thumb", 4)] + [(f"digit_{k}", k - 1) for k in DIGITS]:
        names += [n, n + "_tip"]; cols += [W[:, 1 + 3 * b], W[:, 2 + 3 * b] + W[:, 3 + 3 * b]]
    H = np.stack(cols, 1); return na[:2] + names, np.concatenate([A[:, :2] * up, np.where(up, A[:, 2:3], H[:, :1]), H[:, 1:] * ~up], 1)


def arm_hand_skin(P):
    """胳膊连手是一整块：腕上 6 厘米以上按胳膊，以下按手，交界处两边都是全归前臂。"""
    na, A = _ARM(P); nh, H = hand_skin(P); up = (P[:, 1] > WRIST[1] + 0.06)[:, None]; return na + nh[1:], np.concatenate([A[:, :2] * up, np.where(up, A[:, 2:3], H[:, :1]), H[:, 1:] * ~up], 1)


def tank_skin(P):
    """箱壁鼓胀：四面各由一根骨头往外推。"""
    d = P[:, [0, 2]] / np.maximum(np.hypot(P[:, 0], P[:, 2]), 1e-6)[:, None]; h = sstep(1.50, 1.85, P[:, 1]) * sstep(2.72, 2.37, P[:, 1]) * sstep(0.30, 0.44, np.hypot(P[:, 0], P[:, 2])); W = np.stack([np.clip(d @ v[[0, 2]], 0, 1) ** 2 * h for v in SWELL.values()], 1)
    return ["tank", *[f"swell_{n}" for n in SWELL]], np.concatenate([1 - W.sum(1, keepdims=True), W], 1)


def gum_skin(P):
    r = np.hypot(P[:, 0], P[:, 2]); g = sstep(0.54, 0.30, r); return ["funnel", "gullet"], np.stack([1 - g, g], 1)


# ===== 摆放 =====
def build():
    J = skeleton(); bones = [Bone(n, p, T(*at)) for n, (p, at) in J.items()]; pl = []

    def put(part, M, bone, group="body", atlas="metal", tex=1.0, **k):
        pl.append(Place(part, M, bone, group=group, atlas=atlas, tex=tex * float(np.cbrt(abs(np.linalg.det(M[:3, :3])))), **k)); return pl[-1]
    I = np.eye(4)
    # ----- 漏斗 -----
    for n in ("funnel_cone", "funnel_band"):
        put(n, I, "funnel", "funnel")
    put("funnel_rim", I, "rim", "funnel"); put("funnel_gum", I, "funnel", "gum", "flesh", tex=0.8, skin=gum_skin); put("funnel_water", I, "funnel", "water", tex=0.3, keep=lambda c, n: n[:, 1] > 0.3)
    for row, (n, r, y, L, lean, bone) in enumerate(((30, 0.628, 3.895, 0.085, 122, "teeth"), (26, 0.545, 3.772, 0.075, 126, "funnel"), (20, 0.428, 3.628, 0.065, 130, "gullet"), (14, 0.310, 3.495, 0.055, 134, "gullet"))):
        for i in range(n):
            q = 1 + 0.22 * np.sin(i * 2.39 + row); put("fang", funnel_at(360 * (i + 0.5 * (row % 2)) / n + 3 * np.sin(i * 1.7), y, r) @ R("x", -lean + 9 * np.sin(i * 3.1 + row)) @ S(L * 0.62 * q, L * q, L * 0.62 * q), bone, "teeth", "flesh", tex=1.0, variant=i % 2, lod_max=1)
    for n, a in EYES.items():
        m = eye_frame(a); r = 0.060; put("eye_ball", m @ S(r), f"eye_{n}", "eyes", "flesh", tex=1.4, uv_r=0.86 * r); put("eye_cup", m @ S(r * 1.04), "funnel", "eyes", tex=1.3)
        for w, t in (("up", -20), ("low", 26)):
            put(f"lid_{w}", m @ R("x", t) @ S(r), "funnel", "eyes", tex=1.0)
    for i in range(30):
        put("seam_rivet", funnel_at(12 * i, 3.668, 0.594) @ R("x", 90 - 42), "funnel", "funnel", tex=1.5, lod_max=1)
    # ----- 颈 -----
    put("tank_flange", I, "tank"); put("neck_bead", I, "funnel", "funnel"); put("neck_gut", I, "neck_1", "gut", "flesh", tex=0.5, skin=line_skin(["tank", "neck_1", "neck_2", "neck_3", "funnel"], [(2.82, 0.03), (2.96, 0.03), (3.10, 0.03), (3.20, 0.02)], sign=1))
    for i in range(3):
        put("neck_ring", T(0, 2.826 + 0.14 * i, 0) @ R("y", 47 * i), f"neck_{i + 1}", "neck", variant=i)
    for i in range(8):
        put("stud", funnel_at(45 * i + 11, 2.806, 0.184) @ R("x", 90), "tank", tex=1.3, lod_max=1)
    # ----- 箱 -----
    put("tank_shell", I, "tank", skin=tank_skin)
    for i, y in HOOPS.items():
        put("hoop", T(0, y, 0) @ R("y", 31 * i), f"hoop_{i}", variant=i); put("hoop_lug", funnel_at(-97, y, 0.508), f"hoop_{i}", tex=1.2, lod_max=2)
        for j in range(16):
            a = 22.5 * j + 10
            if abs((a - 20.7 + 180) % 360 - 180) > 13:
                put("stud", funnel_at(a, y, 0.497) @ R("x", 90), f"hoop_{i}", tex=1.3, lod_max=1)
    # ----- 水位管 -----
    g = T(*GAUGE)
    for n in ("gauge_cup", "gauge_cap"):
        put(n, g, "gauge", "gauge", tex=1.2)
    put("gauge_glass", g, "gauge", "glass", tex=0.4); put("gauge_water", g, "gauge", "glass", "flesh", tex=0.4, skin=lambda P: (["gauge", "gauge_float"], np.stack([1 - sstep(GAUGE[1] + 0.02, GAUGE[1] + 0.05, P[:, 1]), sstep(GAUGE[1] + 0.02, GAUGE[1] + 0.05, P[:, 1])], 1)))
    for x in (-0.082, 0.082):
        put("gauge_rod", g @ T(x, 0, -0.012), "gauge", "gauge", tex=1.0)
    for y in (0.055, 0.925):
        put("gauge_clamp", g @ T(0, y, -0.012), "gauge", "gauge", tex=1.0)
    # ----- 手轮 -----
    w = T(*WHEEL) @ R("y", np.degrees(np.arctan2(WHEEL_AXIS[0], WHEEL_AXIS[2]))) @ R("x", 90); put("wheel_ring", w, "wheel", "wheel", tex=1.2, touch=1.0); put("wheel_hub", w, "wheel", "wheel", tex=1.1, touch=0.5)
    # ----- 鹅颈铜管 -----
    p = T(*PIPE_BASE); put("pipe_root", p, "pipe_base", "pipe_0"); put("pipe_flange", p @ T(0.004, 0, 0), "pipe_base", tex=1.0)
    for i in range(5):
        put("pipe_seg", T(*(PIPE - [0, SEG * i, 0])) @ R("y", 73 * i), f"pipe_{i + 1}", f"pipe_{i % 2 + 1}", variant=i % 2, touch=0.3)
    put("nozzle", T(*(PIPE - [0, 5 * SEG, 0])), "nozzle", "nozzle", tex=1.2)
    # ----- 胳膊 -----
    put("hand", T(*WRIST), "arm_fore", "arm", "flesh", tex=1.7, skin=gen_skin if GEN else arm_hand_skin)
    # ----- 腿 -----
    put("pelvis", I, "body", "leg", "flesh", tex=0.8)
    At, As = T(*HIP) @ align(KNEE - HIP), T(*KNEE) @ align(ANKLE - KNEE)
    for s, x in SIDES.items():
        X = S(x, 1, 1); put("leg_skin", X, f"leg_{s}_thigh", "leg", "flesh", tex=1.5, skin=leg_skin(s)); put("foot", X @ T(*ANKLE), f"leg_{s}_sole", "leg", "flesh", tex=1.8, skin=foot_skin(s)); put("hip_cuff", X @ T(*HIP), "body", "cuff")
        for n, M, b in (("brace_thigh", At, "thigh"), ("strap_thigh", At, "thigh"), ("brace_shin", As, "shin"), ("strap_shin", As, "shin"), ("knee_pin", As, "shin"), ("knee_knob", As, "shin")):
            put(n, X @ M, f"leg_{s}_{b}", "brace", tex=1.1)
    return bones, pl


# ===== 皮肤雕刻：煮白、发皱、关节红 =====
def boiled(P, N, axis, girth, joints, perp=None):
    """通用的煮过的皮。axis (n,) 沿肢体走的米数；girth (n,) 绕一圈的角度；joints [(位置, 半宽, 皱多深)]。返回 (位移, 发红)。"""
    w = fbm(P * 9, 2, 101); w2 = fbm(P * 26, 2, 102); j = np.zeros(len(P)); red = np.zeros(len(P)); cr = np.zeros(len(P))
    for c, h, a in joints:
        k = np.exp(-((axis - c) / h) ** 2); j = np.maximum(j, k); cr += a * k
    # 泡久了的皱：顺着肢体的软长褶，有宽有窄，弯着走；不是裂纹
    ring = np.stack([P[:, 0] / 0.065, axis * 5.0, (P[:, 2] if perp is None else perp) / 0.065], 1); m = fbm(ring * 1.25 + 0.15 * w[:, None], 2, 103); prune = soft.soft_folds(2.0 * m, 1.3); fine = soft.soft_folds(axis * 34 + 2.4 * fbm(ring * 2.2, 2, 104), 1.5) * sstep(-0.05, 0.35, fbm(P * 7 + 5.0, 2, 108))
    d = 0.0034 * w + 0.0007 * w2 + 0.0017 * prune * (1 - 0.6 * j) + 0.0009 * fine * (1 - j)
    # 关节处横皱
    d += cr * 0.0036 * soft.soft_folds(axis * 40 + 1.6 * w + 0.6 * np.sin(2 * girth), 2.0)
    # 皮下的血管：从粗到细
    v = ridge(fbm(ring * [1.5, 1.1, 1.5] + 0.18 * w[:, None] + 3.3, 2, 105), 0.045) * sstep(-0.1, 0.25, fbm(P * 5, 2, 106)); d += 0.0019 * v
    # 水泡：稀疏几粒，关节和下端多
    b = worley(P * 26, 107); bl = np.where(b[:, 2] < 0.05 + 0.12 * j, np.sqrt(np.clip(1 - (b[:, 0] / 0.36) ** 2, 0, 1)), 0); d += 0.0042 * bl
    red = np.clip(0.14 + 0.85 * j * (0.75 + 0.5 * w) + 0.25 * v + 0.30 * bl * (1 - j) + 0.22 * sstep(-0.1, 0.5, m), 0, 1); return d, red


def sculpt_leg(P, N):
    s = -P[:, 1]; g = np.arctan2(P[:, 0], P[:, 2]); d, red = boiled(P, N, s, g, [(0.745, 0.070, 0.9), (0.02, 0.10, 0.3)]); f = np.abs(g)
    # 膝盖骨、胫骨脊、大腿和小腿的肌束、膝窝的筋
    pat = np.exp(-((s - 0.735) / 0.036) ** 2 - (g / 0.62) ** 2); d += 0.0135 * pat - 0.0050 * np.exp(-((np.hypot((s - 0.735) / 0.052, g / 0.85) - 1.0) / 0.22) ** 2) + 0.006 * np.exp(-((s - 0.805) / 0.018) ** 2 - (g / 0.30) ** 2)
    d += 0.0050 * np.exp(-((g + 0.12) / 0.20) ** 2) * sstep(0.80, 0.90, s) - 0.0030 * np.exp(-((g - 0.42) / 0.20) ** 2) * sstep(0.82, 0.92, s); d += 0.0070 * np.sin(3 * g + 2.2 * s + 0.6) * sstep(0.64, 0.48, s) * sstep(0.02, 0.15, s); d += 0.0065 * np.sin(2 * g + 3.0) * sstep(0.84, 0.94, s) * sstep(1.15, 1.02, s)
    d += 0.0060 * (np.exp(-((f - 2.55) / 0.14) ** 2)) * np.exp(-((s - 0.72) / 0.11) ** 2); return d, red


def arm_muscle(P):
    """胳膊的肌肉起伏，沿法线推多少。低模、高模都推，侧影上才看得出来。"""
    s = -P[:, 1]; g = np.arctan2(P[:, 0], P[:, 2]); arc = lambda c: (g - c + np.pi) % (2 * np.pi) - np.pi
    run = lambda c, w, a0, a1, b0, b1: np.exp(-(arc(c) / w) ** 2) * sstep(a0, a1, s) * sstep(b1, b0, s)      # 一条顺着胳膊走的肌束：中线角度、半宽、从哪起到哪止
    # 肩头的三角肌收成一个尖，上臂前后两块，肘下外侧那块斜着绕到腕上，内侧一块屈肌；块和块之间有沟
    d = 0.0159 * run(1.25, 0.95 * (1 - 0.65 * sstep(0.12, 0.34, s)), 0.02, 0.12, 0.26, 0.38) + 0.0217 * run(0.35, 0.62, 0.20, 0.36, 0.52, 0.66) + 0.0181 * run(2.75, 0.60, 0.16, 0.30, 0.46, 0.64)
    d -= 0.0123 * (run(1.55, 0.16, 0.30, 0.38, 0.54, 0.64) + run(-1.35, 0.20, 0.20, 0.30, 0.54, 0.64)); k = s - 0.66
    d += 0.0217 * run(1.75 - 1.9 * k, 0.44, 0.60, 0.76, 0.98, 1.26) + 0.0159 * run(-0.75 - 0.5 * k, 0.50, 0.72, 0.84, 0.98, 1.22) + 0.0138 * run(2.9 - 0.7 * k, 0.40, 0.76, 0.88, 1.00, 1.24); d -= 0.0116 * (run(1.02 - 1.9 * k, 0.13, 0.74, 0.86, 1.05, 1.30) + run(2.35 - 1.3 * k, 0.13, 0.76, 0.88, 1.05, 1.28))
    return d


def sculpt_arm(P, N):
    s = -P[:, 1]; g = np.arctan2(P[:, 0], P[:, 2]); d, red = boiled(P, N, s, g, [(0.70, 0.060, 0.9), (1.46, 0.045, 0.8)]); f = np.abs(g); d += arm_muscle(P); arc = lambda c: (g - c + np.pi) % (2 * np.pi) - np.pi
    run = lambda c, w, a0, a1, b0, b1: np.exp(-(arc(c) / w) ** 2) * sstep(a0, a1, s) * sstep(b1, b0, s)      # 一条顺着胳膊走的肌束：中线角度、半宽、从哪起到哪止
    # 肘尖、前臂的筋、腕骨
    d += 0.0130 * np.exp(-((s - 0.712) / 0.028) ** 2 - ((f - np.pi) / 0.45) ** 2) + 0.0062 * (run(0.55 + 0.9 * (1.4 - s), 0.15, 0.95, 1.12, 1.40, 1.47) + run(-0.35 - 0.7 * (1.4 - s), 0.13, 0.95, 1.12, 1.40, 1.47) + 0.8 * run(2.3, 0.16, 0.95, 1.12, 1.40, 1.47)); d += 0.0070 * np.exp(-((s - 1.44) / 0.022) ** 2) * (np.exp(-(arc(2.5) / 0.40) ** 2) + 0.6 * np.exp(-(arc(0.3) / 0.40) ** 2))
    return d, np.clip(red + 0.25 * np.exp(-((s - 0.72) / 0.10) ** 2), 0, 1)


def sculpt_foot(P, N):
    P0 = P; a14 = np.radians(14); c, s = np.cos(a14), np.sin(a14); k0 = sstep(0.16, 0.06, P[:, 1])[:, None]; P = P * (1 - k0) + k0 * np.stack([P[:, 0] * c - P[:, 2] * s, P[:, 1], P[:, 0] * s + P[:, 2] * c], 1)      # 转回正着的脚上画
    up = (KNEE - ANKLE) / np.linalg.norm(KNEE - ANKLE); h = P0 @ up; z = P[:, 2]; q = sstep(-0.02, 0.09, z); axis = h * (1 - q) - z * q; g = P[:, 0] / 0.05; d, red = boiled(P, N, axis, g, [(0.0, 0.045, 0.5), (-0.245, 0.020, 0.5)], z * (1 - q) + P[:, 1] * q)
    top = sstep(0.0, 0.6, N[:, 1]); x = P[:, 0]; k = np.clip((z - 0.0) / 0.17, 0, 1)          # 脚背五条筋，从踝散到趾根
    for i, xt in enumerate((-0.033, -0.006, 0.015, 0.034, 0.050)):
        d += 0.0042 * top * np.exp(-((x - xt * k - 0.002) / 0.0050) ** 2) * sstep(0.03, 0.07, z) * sstep(0.21, 0.17, z)
    toe = sstep(0.215, 0.235, z); nail = np.zeros(len(P))                                 # 趾甲
    for xt, zt, r in ((-0.040, 0.297, 0.0130), (-0.009, 0.301, 0.0086), (0.0195, 0.285, 0.0082), (0.0465, 0.263, 0.0077), (0.0725, 0.231, 0.0072)):
        nail = np.maximum(nail, sstep(1.0, 0.85, np.maximum(np.abs(x - xt) / r, np.abs(z - zt) / (r * 1.1))) * sstep(0.35, 0.65, N[:, 1]))
    d = d * (1 - 0.8 * nail) - 0.0016 * nail; heel = np.exp(-((P - [0.002, -0.05, -0.085]) ** 2).sum(1) / 0.035 ** 2); red = np.clip(np.maximum(red, 0.65 * toe + 0.55 * heel) * (1 - 0.7 * nail), 0, 1); return d, red


def sculpt_hand(P, N):
    y, z = P[:, 1], P[:, 2]; g = P[:, 2] / 0.05; nz = np.array([DIGITS[k][0] for k in DIGITS]); z = z / (1 + 0.24 * sstep(-0.2, -0.33, y)); i = np.abs(z[:, None] - nz).argmin(1); ry = np.array([DIGITS[k][1] for k in DIGITS])[i]; L = np.array([DIGITS[k][2] for k in DIGITS])[i]; s = -(y - ry) / L; w = fbm(P * 14, 2, 121); d, red = boiled(P, N, -y, g, [(-0.02, 0.055, 0.8)]); back = sstep(-0.1, 0.5, N[:, 0]); f = sstep(-0.05, 0.05, s)
    for c, h, a in ((0.02, 0.080, 0.0013), (0.51, 0.065, 0.0014), (0.80, 0.040, 0.0010)):      # 指节：手背一侧叠着横皱，骨头顶出来
        k = np.exp(-((s - c) / h) ** 2); d += k * back * (a * soft.soft_folds(s * L * 95 + 0.8 * w, 1.6) + 0.0010); red = np.maximum(red, 0.75 * k * (0.45 + 0.55 * back) * (0.8 + 0.8 * w))
    for zt in nz:                                          # 手背的筋
        k = np.clip(-y / 0.19, 0, 1); d += 0.0038 * back * np.exp(-((z - zt * (0.25 + 0.75 * k)) / 0.0048) ** 2) * sstep(0.02, 0.05, -y) * sstep(0.20, 0.17, -y)
    tip = sstep(0.86, 0.98, s); nail = sstep(0.875, 0.89, s) * sstep(1.0, 0.985, s) * sstep(0.35, 0.65, N[:, 0]) * sstep(0.0112, 0.0094, np.abs(z - nz[i] * 1.05)); d = d * (1 - 0.8 * nail) + 0.0008 * nail; return d, np.clip(np.maximum(red, 0.7 * tip) * (1 - 0.7 * nail), 0, 1)


def sculpt_arm_hand(P, N):
    """腕上下 2 厘米里从胳膊的画法过渡到手的画法。"""
    t = sstep(0.055, 0.010, P[:, 1]); da, ra = sculpt_arm(P + ARM_UP, N); dh, rh = sculpt_hand(P, N); return da * (1 - t) + dh * t, ra * (1 - t) + rh * t


def sculpt_pelvis(P, N):
    return boiled(P, N, P[:, 1], np.arctan2(P[:, 0], P[:, 2]), [])


def sculpt_copper(seed, amp=0.0040):
    """薄铜皮：手敲过的缓坑，几处磕瘪，卷过的接缝。"""
    def fn(P, N):
        o = P + seed * 5.3; d = amp * fbm(o * 5.5, 2, 131) + 0.35 * amp * fbm(o * 13, 2, 132); q = worley(o * 3.1, 133); d -= np.where(q[:, 2] < 0.30, 1 - sstep(0.0, 0.42, q[:, 0]), 0) * amp * 2.2; return d, np.zeros(len(P))
    return fn


def sculpt_rim(P, N):
    a = np.arctan2(P[:, 0], P[:, 2]); d = 0.0035 * fbm(P * 6, 2, 141); D = np.zeros_like(P); D[:, 1] = 0.007 * fbm(np.stack([np.cos(a), np.sin(a), 0 * a], 1) * 2.2, 2, 142); u = (a - 2.4) * 0.752; return N * (d - 0.010 * np.exp(-(u / 0.007) ** 2) + 0.004 * sstep(0.0, 0.01, u) * sstep(0.10, 0.09, u))[:, None] + D, np.zeros(len(P))


def sculpt_gum(P, N):
    """漏斗里的肉：竖着的褶，往喉咙收；埂上发红，挂着筋。"""
    a = np.arctan2(P[:, 0], P[:, 2]); r = np.hypot(P[:, 0], P[:, 2]); w = fbm(P * 7, 3, 151); wr = worley(np.stack([np.cos(a) * 5, np.sin(a) * 5, r * 9], 1) + 0.5 * w[:, None], 152); d = 0.010 * w + 0.0060 * folds(a * 34 / (2 * np.pi) + 1.0 * w, 0.35) + 0.0035 * sstep(0.0, 0.3, wr[:, 1]) + 0.0015 * fbm(P * 30, 2, 153); return d * sstep(0.03, 0.10, r), np.clip(0.25 + 0.5 * w + 0.35 * sstep(0.45, 0.25, r), 0, 1)


def sculpt_gut(P, N):
    w = fbm(P * 12, 2, 161); return 0.004 * w + 0.003 * folds(P[:, 1] * 55 + w, 0.4), 0.4 + 0.3 * w


SCULPT = {"leg_skin": (0.0058, sculpt_leg), "foot": (0.0042, sculpt_foot), "hand": (0.0038, sculpt_arm_hand), "pelvis": (0.012, sculpt_pelvis), "funnel_cone": (0.024, sculpt_copper(1.0)), "funnel_band": (0.022, sculpt_copper(2.0, 0.0030)), "tank_shell": (0.032, sculpt_copper(3.0, 0.0055)), "funnel_rim": (0.014, sculpt_rim),
          "funnel_gum": (0.017, sculpt_gum), "neck_gut": (0.012, sculpt_gut)}


def vertex_normals(V, F):
    """逐顶点的平滑法线；同一位置的顶点取同一个，推的时候不会裂开。"""
    c = V[F]; n = np.cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0]); _, k = np.unique(np.round(V, 5), axis=0, return_inverse=True); k = k.reshape(-1); f = k[F].reshape(-1); s = np.stack([np.bincount(f, np.repeat(n[:, i], 3), k.max() + 1) for i in range(3)], 1)
    return (s / np.maximum(np.linalg.norm(s, axis=1, keepdims=True), 1e-20))[k]


def ease_wrist(V, F, n):
    """把胳膊和手并起来那一圈棱抹平：只动腕上那几厘米，同一位置的顶点一起动。"""
    _, a, k = np.unique(np.round(V, 5), axis=0, return_index=True, return_inverse=True); k = k.reshape(-1); X = V[a].astype(float); f = k[F]; e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]); e = np.unique(np.concatenate([e, e[:, ::-1]]), axis=0); c = np.maximum(np.bincount(e[:, 0], minlength=len(X)), 1)[:, None]; w = (sstep(0.0, 0.018, X[:, 1]) * sstep(0.072, 0.050, X[:, 1]))[:, None]
    for _ in range(n):
        X += 0.6 * w * (np.stack([np.bincount(e[:, 0], X[e[:, 1], i], len(X)) for i in range(3)], 1) / c - X)
    return X[k].astype(V.dtype)


def prepare(parts):
    if GEN:                                       # 整件换掉，下面三步手工雕的加工都不做
        parts["hand"] = GEN.part(parts["hand"]["lo"][2][0][0])
    for q, n in () if GEN else (("lo", 2), ("hi", 12)):
        f, i, prims, L = parts["hand"][q]; parts["hand"][q] = (f, i, [(m, ease_wrist(V, F, n), F, uv) for m, V, F, uv in prims], L)
    for n, d in list(parts.items()):
        if n in SCULPT and not (GEN and n == "hand"):
            f, i, prims, L = d["hi"]; prims = soft.sculpt_cached("rain_catcher", n, prims, *SCULPT[n]); d["hi"] = (f, i, prims, L)
    for q in ("lo", "hi"):
        f, i, prims, L = parts["leg_skin"][q]; out = []
        for m, V, F, uv in prims:
            P, W = leg_bend(V); out.append((m, P, F, uv))
            if q == "lo":
                LegSkin.learn(P, W)
        parts["leg_skin"][q] = (f, i, out, L)
    if not GEN:
        f, i, prims, L = parts["hand"]["lo"]; parts["hand"]["lo"] = (f, i, [(m, V + vertex_normals(V, F) * arm_muscle(V + ARM_UP)[:, None], F, uv) for m, V, F, uv in prims], L)
    for n in list(parts):
        f, i, prims, L = parts[n]["lo"]; parts[n + "~"] = {"lo": parts[n]["lo"], "hi": ("~" + f, i, [(m, V, F, None) for m, V, F, _ in prims], L)}


# ===== 对照用的站姿：DESIGN 的待机是弓着的，效果图是直立 =====
FACE_08 = float(np.degrees(np.arctan2(-5.15, 15.35)))      # 08 的对照机位在它右前方 18.5 度，图上的眼睛和水位管却是正对镜头的，所以站姿转过去迎着镜头


def look(t=0.0, level=0.57):
    """concept/08.jpg 的站姿。返回 骨名 -> 局部矩阵。"""
    J = skeleton(); at = {n: p for n, (_, p) in J.items()}; rest = {n: T(*(at[n] - at[p])) if p else T(*at[n]) for n, (p, _) in J.items()}; w = 2 * np.pi * t / 4; o = {}
    spray = np.array([0.42, -0.16, 0.87]); wide = np.cross(spray, [0, 1.0, 0]) * -1; m = np.eye(4); m[:3, 0] = wide / np.linalg.norm(wide); m[:3, 1] = -spray / np.linalg.norm(spray); m[:3, 2] = np.cross(m[:3, 0], m[:3, 1])      # 喷嘴：口朝前，扁缝放平
    if m[0, 0] < 0:
        m[:3, 0] *= -1; m[:3, 2] *= -1
    turn = dict(root=R("y", FACE_08), arm_upper=R("z", 12) @ R("x", -4 + np.sin(w)), arm_fore=R("z", -12) @ R("x", -9 - 1.5 * np.sin(w + 1)), arm_palm=R("y", -78) @ R("x", 6 + 3 * np.sin(w + 2)), pipe_1=R("z", -38), pipe_2=R("z", 26), pipe_3=R("z", 24), pipe_4=R("z", 24 + np.sin(w)), pipe_5=R("z", 20 + np.sin(w - 1)), nozzle=R("z", -56) @ m, thumb=R("x", 6), neck_2=R("z", 0.6 * np.sin(w)), funnel=R("x", 0.8 * np.sin(w + 0.6)))
    close = {1: 8, 2: 3, 3: -4, 4: -13}      # 手静止时四指外张，08 里是并着垂下来的
    for k in DIGITS:
        turn[f"digit_{k}"] = R("z", -7 - 4 * k - 3 * np.sin(w + k)) @ R("x", 3 * (k - 2.4) + close[k]); turn[f"digit_{k}_tip"] = R("z", -10 - 4 * np.sin(w + k + 1))
    for n, m in turn.items():
        o[n] = rest[n] @ m
    o["gauge_float"] = rest["gauge_float"] @ T(0, level + 0.01 * np.sin(2 * w), 0); return o


def make():
    _gen_hand.require(GEN)
    bones, pl = build(); seen = set()
    for q in pl:
        k = (q.part, q.atlas, q.variant)
        if k in seen:
            q.part += "~"
        seen.add(k)
    at = {b.name: b.M for b in bones}; notes = {"ik_legs": {f"leg_{s}": [f"leg_{s}_thigh", f"leg_{s}_shin", f"leg_{s}_sole"] for s in SIDES}, "wheel_axis": (WHEEL_AXIS / np.linalg.norm(WHEEL_AXIS)).round(4).tolist(), "eyes": {f"eye_{n}": a for n, a in EYES.items()}, "gauge_level": [0.0, 0.86]}
    sockets = {"nozzle": ("nozzle", at["nozzle"] @ T(0, -0.262, 0)), "brim": ("funnel", T(0, 4.0, 0)), "gauge_leak": ("gauge", T(*(GAUGE + [0, 0.45, 0.04]))), "drain": ("wheel", T(*(WHEEL + 0.05 * WHEEL_AXIS)))}
    return Asset("rain_catcher", bones, pl, prepare=prepare, sockets=sockets, rig_notes=notes, clips={"rain_ref_stand": (4.0, 15, look)}, cage=0.02, micro=0.012, lods=(0.45, 0.18, 0.06), lod_err=(0.004, 0.012, 0.03))


VIEW = dict(at=(0, 2.0, 0), dist=10.5, h=2.6, fov=26, r=3.6)


def compare(k):
    """08.jpg 里它那一格，同比例正面。"""
    r = k.ref("concept/08.jpg", w=2720)[270:1330, 1310:1790]; H = 1060 / 250; m = k.model("rain_catcher"); v = k.Viewer(960, 2120, ss=1); v.set(sun=(-0.45, 0.85, 0.6), sun_col=(2.5, 2.4, 2.2), env=1.5, wet=0.35, exposure=1.45, bg=((0.27, 0.27, 0.25), (0.33, 0.33, 0.31)))
    cx, cy = (1310 + 240 - 1548) / 250, (1300 - 800) / 250; D = 26; im = v.render([(m, m.geometry(0, "rain_ref_stand", 0.0), None)], (cx, cy + 1.3, D), (cx, cy, 0), fov=np.degrees(2 * np.arctan(H / 2 / D)), ground=False, shadow_r=3.4, shadow_at=(0, 2, 0))
    k.save(k.ROOT / "review/rain_catcher_vs_ref.jpg", k.side(k.cv2.resize(r, (960, 2120), interpolation=2), im))


def measure(geo):
    """检查用：名字 -> (量出来的, 设计值, 允许误差)，米。"""
    P = np.concatenate([g[0] for g in geo]); cu = np.concatenate([g[0] for g in geo if "copper" in g[5]["name"]]); top = cu[cu[:, 1] > 3.9]; tank = cu[(cu[:, 1] > 1.8) & (cu[:, 1] < 2.0)]
    return {"总高": (P[:, 1].max(), 4.0, 0.03), "脚底": (P[:, 1].min(), 0.0, 0.015), "漏斗口径（连卷边）": (np.ptp(top[:, 0]), 1.55, 0.08), "水箱直径": (np.ptp(tank[:, 0]), 0.95, 0.02)}
