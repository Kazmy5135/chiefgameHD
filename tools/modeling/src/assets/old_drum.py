"""老汽包：会走的卧式锅炉。部件摆放、骨骼、软连接。单位米，+Y 上，+Z 前，左侧是 +X。尺寸依据 DESIGN.md 1.4-9，骨架在 src/sculta/old_drum/skeleton.json。"""
import hashlib
import json
from pathlib import Path

import numpy as np

from assets import _gen_hand, _soft
from assets._heavy import FRONT, SIDES, Skeleton, bundles, emboss, same_view
from scipy.spatial.transform import Rotation

from pipeline.anim import smooth
from pipeline.assemble import Asset, Place
from pipeline.xf import R, S, T, bone_frame

ARM_IN = 4.2                                                     # 炉门关着时手臂要往肚子里退多少米（静止姿态是伸在外面的）
AXIS = 4.9                                                       # 筒轴离地
GAP = 0.34                                                       # 静止时环缝开着多少（设定图的样子）；合拢 = 每节筒圈往回推 GAP
RING_Z = {"ring_1": 4.08, "ring_2": 2.04, "body": 0.0, "ring_4": -2.04, "ring_5": -4.08}
SEAMS = [("ring_1", "ring_2", 3.06), ("ring_2", "body", 1.02), ("body", "ring_4", -1.02), ("ring_4", "ring_5", -3.06)]   # 前一节、后一节、缝的位置
CAP_F, CAP_R = 4.93, -4.93
BUDGET_MB = 48                  # Boss 上限 48
VIEW = dict(at=(0, 4.6, 0.6), dist=33, h=5.0, fov=24, r=10)

GEN = {s: _gen_hand.load(f"drum_{s}") for s in "lr"}; GEN = GEN if all(GEN.values()) else None      # 图片生成的白模加工的手，左右各一只；缺数据时重出会报错，见 _gen_hand.require
OLD_FINGERS = Path(__file__).resolve().parents[1] / "sculta/old_drum/fingers_hand_made.json"          # 手工那只手的手指关节，只在 HAND_MADE_HANDS=1 时用
Z = lambda z: T(0, AXIS, z) @ FRONT                              # 筒坐标：脚本里写的就是模型轴
lateral = lambda c, n: np.abs(n[:, 2]) < 0.985
# 筒圈：里面的孔壁看不见，不要
def ring_keep(z):
    return lambda c, n: np.hypot(c[:, 0], c[:, 1] - AXIS) > 2.262


def radial(axis_z, r=0.0):
    return lambda c, n: (n[:, 0] * c[:, 0] + n[:, 1] * (c[:, 1] - AXIS)) > r


def chain_skin(names, pts, soft):
    """沿一串关节的平滑权重：pts 是关节位置（第一根骨头起点开始），soft 是每个关节两边过渡多宽。"""
    P0 = np.asarray(pts, float); seg = np.linalg.norm(np.diff(P0, axis=0), axis=1); cum = np.r_[0, np.cumsum(seg)]; d = (P0[-1] - P0[0]) / np.linalg.norm(P0[-1] - P0[0])

    def fn(P):
        s = (P - P0[0]) @ d; W = np.ones((len(P), len(names)))
        for i, w in enumerate(soft):                               # 第 i 根和第 i+1 根的分界
            t = np.clip((s - cum[i + 1] + w) / (2 * w), 0, 1); t = t * t * (3 - 2 * t); W[:, :i + 1] *= (1 - t)[:, None]; W[:, i + 1:] *= t[:, None]
        # 上面乘出来的不是归一的：第 k 根 = 过了前面所有分界、没过后面第一个
        return names, W / W.sum(1, keepdims=True)
    return fn


def hand_skin(sk, s):
    """手的权重：每个点找最近的手指，按沿指方向的位置在相邻指节间过渡；掌心归手骨。"""
    fs = [[f"finger_{s}{f}_{k}" for k in (1, 2, 3)] for f in range(1, 6)]; names = [f"arm_{s}_hand"] + [n for f in fs for n in f] + [f"arm_{s}_fore"]; A = np.linalg.inv(sk.M[f"arm_{s}_hand"])

    def fn(P):
        D = np.full((len(P), 5), 9.0); par = np.zeros((len(P), 5, 3))
        for i, f in enumerate(fs):
            pts = [sk.at[n] for n in f] + [sk.to[f[2]]]
            for j in range(3):
                a, b = pts[j], pts[j + 1]; L = np.linalg.norm(b - a); y = (b - a) / L; t = (P - a) @ y; q = np.clip(t, 0 if j else -0.05, L + (1 if j == 2 else 0)); d = np.linalg.norm(P - a - q[:, None] * y, axis=1)
                D[:, i] = np.minimum(D[:, i], d); w = 0.030 if j == 0 else 0.018; u = np.clip((t + w) / (2 * w), 0, 1); par[:, i, j] = u * u * (3 - 2 * u)
        W = np.zeros((len(P), 16)); near = np.exp(-((D - D.min(1, keepdims=True)) / 0.010) ** 2); near /= near.sum(1, keepdims=True)
        for i in range(5):
            a, b, c = par[:, i].T; W[:, 1 + 3 * i] += near[:, i] * a * (1 - b); W[:, 2 + 3 * i] += near[:, i] * a * b * (1 - c); W[:, 3 + 3 * i] += near[:, i] * a * b * c
        W[:, 0] = 1 - W.sum(1); y = P @ A[1, :3] + A[1, 3]; q = np.clip((y + 0.10) / 0.20, 0, 1); q = q * q * (3 - 2 * q)     # 腕两侧 10 厘米和手臂同一条过渡
        return names, np.column_stack([np.maximum(W, 0) * q[:, None], 1 - q])
    return fn


def gen_skin(sk, s, M, chain):
    """生成的手连胳膊：腕上 13 厘米以外按胳膊那条链，以内照数据里的权重。"""
    h = GEN[s]; A = np.linalg.inv(M); order = [4, 0, 1, 2, 3]; pick = [1 + 3 * b + j for b in order for j in range(3)]; names = [f"finger_{s}{f}_{k}" for f in range(1, 6) for k in (1, 2, 3)]

    def fn(P):
        na, C = chain(P); Q = P @ A[:3, :3].T + A[:3, 3]; W = h.weights(Q); far = (Q[:, 1] > 0.13)[:, None]
        return na + names, np.concatenate([C[:, :2] * far, np.where(far, C[:, 2:4], W[:, [16, 0]]), W[:, pick] * ~far], 1)
    return fn


def seam_skin(i, a, b, z0):
    """环缝里的肉和筋：两头跟着筒圈，中间一半跟着最近的两根 flesh 骨头，能一块块往外鼓。"""
    fb = [f"flesh_{i}_{k}" for k in (1, 2, 3, 4)]

    def fn(P):
        u = (P[:, 2] - z0) / (GAP / 2); t = np.clip((u + 1) / 2, 0, 1); f = 0.6 * np.clip(1 - u * u, 0, 1); q = ((np.arctan2(P[:, 1] - AXIS, P[:, 0]) / (np.pi / 2) - 0.5) % 4); k = np.floor(q).astype(int) % 4; s = q - np.floor(q)
        W = np.zeros((len(P), 6)); n = np.arange(len(P)); W[:, 0] = t * (1 - f); W[:, 1] = (1 - t) * (1 - f); W[n, 2 + k] = f * (1 - s); W[n, 2 + (k + 1) % 4] += f * s
        return [a, b] + fb, W
    return fn


# 站姿上四指并拢、自然垂着微微弯，照设定图 10，左右手不一样。食指到小指：(往中间收, 指根弯, 中节弯, 末节弯)，度。
# 按成品的骨局部轴：绕 X 负角往掌心弯。sk.pose 的手指轴是反的，所以不经过它，直接写进结果
RELAX = {"l": ((7, 4, 6, 4), (2.5, 2, 5, 3), (-3, 4, 7, 4), (-9, 7, 9, 5)), "r": ((6, 1, 4, 3), (2.5, 4, 8, 4), (-4, 6, 9, 5), (-10, 5, 7, 4))}


def concept_pose(sk, open=0.0, hands=True):
    """设定图 10 的姿势：炉门敞开、两手垂下来、烟囱盖翻开。环缝静止就是设定图的开度；open 再拉开（-GAP 是合拢）。"""
    d = {"ring_2": T(0, 0, open), "ring_1": T(0, 0, open), "ring_4": T(0, 0, -open), "ring_5": T(0, 0, -open), "stack_lid": R("x", -48), "needle_l": R("z", -118), "needle_r": R("z", -118), "door_l": R("y", 104), "door_r": R("y", -96)}
    if hands:
        for s, x in SIDES.items():
            d |= sk.aim([(f"arm_{s}_upper", (x * 0.52, -0.46, 0.72), (x * 0.5, 0.7, 0.1)), (f"arm_{s}_fore", (-x * 0.22, -0.80, 0.56), (x * 0.15, 0.5, 0.8)), (f"arm_{s}_hand", (-x * 0.04, -0.90, 0.42), (0, 0.42, 0.90))])
            for f in range(1, 6):
                for k in (1, 2, 3):
                    if f == 1:
                        d[f"finger_{s}{f}_{k}"] = R("y", x * 6)
    out = sk.pose(d)
    if hands:
        out |= {f"finger_{s}{f}_{k}": R("z", x * q[0] * (k == 1)) @ R("x", -q[k]) for s, x in SIDES.items() for f, q in zip(range(2, 6), RELAX[s]) for k in (1, 2, 3)}
    return out


def show(sk):
    """演示用的 8 秒循环，不是正式动作：开门伸手、眨眼、六只手轮转一圈、烟囱盖翻开；环缝先合拢再拉开鼓肉。给动作会话看各关节往哪边动。"""
    rest = {b.name: b for b in sk.bones()}; local = {n: (np.linalg.inv(rest[b.parent].M) @ b.M if b.parent else b.M) for n, b in rest.items()}; A = concept_pose(sk)
    env = lambda t, a, b, c, d: float(smooth((t - a) / (b - a)) * (1 - smooth((t - c) / (d - c))))

    def part(X, k):
        m = np.eye(4); m[:3, :3] = Rotation.from_rotvec(Rotation.from_matrix(X[:3, :3]).as_rotvec() * k).as_matrix(); m[:3, 3] = X[:3, 3] * k; return m

    def fn(t):
        door, arm, lid = env(t, 0.2, 0.9, 6.9, 7.7), env(t, 1.3, 2.4, 5.4, 6.3), env(t, 2.0, 2.4, 6.0, 6.5); shut, burst = env(t, 2.6, 3.4, 3.8, 4.1), env(t, 3.9, 4.25, 5.2, 7.2); o = -GAP * shut + 0.12 * burst
        X = {n: part(m, door if "door" in n else lid if n == "stack_lid" else arm) for n, m in A.items()}
        d = {"ring_2": T(0, 0, o), "ring_1": T(0, 0, o), "ring_4": T(0, 0, -o), "ring_5": T(0, 0, -o)}
        for s in SIDES:                                        # 门关着时手臂缩在肚子里：沿自己的方向退 ARM_IN 米
            d[f"arm_{s}_slide"] = T(*(-ARM_IN * (1 - env(t, 0.75, 2.1, 5.9, 7.1)) * sk.M[f"arm_{s}_upper"][:3, 1]))
        for i in range(1, 5):
            for k in range(4):
                a = np.radians(45 + 90 * k); q = 0.05 * burst * (1 + 0.3 * np.sin(9 * t + i + 2 * k)); d[f"flesh_{i}_{k + 1}"] = T(q * np.cos(a), q * np.sin(a), 0)
        for j, e in enumerate(["c", "l1", "r1", "l2", "r2", "l3", "r3"]):
            u = 0.9 + 0.05 * j; d[f"lid_{e}"] = R("x", 122 * (env(t, u, u + 0.1, u + 0.14, u + 0.3) + env(t, 3.8, 3.9, 4.0, 4.3)))
        for s in SIDES:
            for n in (1, 2, 3):
                d[f"valve_{s}{n}"] = R("x", 300 * env(t, 0.5, 3.0, 4.5, 7.5))
        X |= sk.pose(d); return {n: local[n] @ m for n, m in X.items()}
    return fn


def strip_uv(part, end):
    """粗圆筒的展开：绕一圈铺成一条带子。Sculta 会把端面和法兰面铺成 5 米宽的圆环，中间全空着，太费贴图。
    end：端面的 |z|，端面沿半径接着往外铺；缺口里的断壁保留原来的展开。"""
    mat, V, F, uv = part; P = V[F]; n = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-20); c = P.mean(1); rc = np.hypot(c[:, 0], c[:, 2])
    face = np.abs(np.abs(c[:, 1]) - end) < 3e-3; wall = (np.abs((n[:, 0] * c[:, 0] + n[:, 2] * c[:, 2]) / rc) < 0.35) & ~face
    th = np.arctan2(P[..., 0], P[..., 2]) / (2 * np.pi); ref = np.arctan2(c[:, 0], c[:, 2])[:, None] / (2 * np.pi); th = ref + (th - ref + 0.5) % 1.0 - 0.5; r = np.hypot(P[..., 0], P[..., 2])
    v = P[..., 1] + np.where(face[:, None], np.sign(c[:, 1:2]) * (2.60 - r), 0.0); u = th * 2 * np.pi * 2.5; q = np.stack([u, v], -1)
    ax = wall & (np.abs(n[:, 1]) > 0.6); tg = wall & ~ax            # 台阶和断壁：朝轴向的按（弧长, 半径）铺，朝切向的按（半径, 轴向）铺，各自挪开
    q[ax] = np.stack([u, r + 50.0 + 10 * np.sign(n[:, 1:2]) + 3 * np.sign(c[:, 1:2])], -1)[ax]; nt = np.sign(n[:, 0] * c[:, 2] - n[:, 2] * c[:, 0])[:, None]      # 豁口左右两壁分开放
    q[tg] = np.stack([r + 200.0 + 20 * np.round(c[:, 0:1] * 2) + 5 * nt, P[..., 1] + 20 * np.round(c[:, 2:3] * 2)], -1)[tg]
    return mat, P.reshape(-1, 3), np.arange(3 * len(F)).reshape(-1, 3), q.reshape(-1, 2)


def cached_sculpt(name, prims, h, fn):
    """雕一次要十来秒：形体、步长和这个文件都没变就用上次的。"""
    key = hashlib.sha1(b"".join([str(h).encode(), Path(__file__).read_bytes(), Path(_soft.__file__).read_bytes()] + [np.asarray(q).tobytes() for p in prims for q in p[1:3]])).hexdigest()[:16]
    f = Path(__file__).resolve().parents[2] / ".cache/old_drum_sculpt" / f"{name}.npz"
    if f.exists():
        z = np.load(f)
        if str(z["key"]) == key:
            return [(prims[0][0], z["V"], z["F"], z["m"])]
    r = _soft.sculpt(prims, h, fn); assert len(r) == 1; f.parent.mkdir(parents=True, exist_ok=True); np.savez(f, key=key, V=r[0][1], F=r[0][2], m=r[0][3]); return r


# 皮下的血管：(角度, 离肩多远) 的折线，角度 0 是拇指一侧，90 度是手心一侧，-90 度是手背
VEINS = [([(20, 1.95), (6, 2.12), (14, 2.30), (-4, 2.50), (4, 2.68), (-16, 2.88), (-10, 3.05), (-34, 3.30)], 1.0), ([(-4, 2.50), (-30, 2.62), (-38, 2.80), (-62, 2.96), (-70, 3.30)], 0.85), ([(-150, 1.98), (-138, 2.16), (-146, 2.36), (-124, 2.55), (-128, 2.76), (-104, 2.95), (-108, 3.30)], 0.95), ([(-124, 2.55), (-96, 2.66), (-84, 2.82), (-62, 2.96)], 0.7),
         ([(58, 1.80), (72, 2.02), (62, 2.22), (84, 2.42), (76, 2.60), (92, 2.84)], 0.9), ([(62, 2.22), (38, 2.36), (30, 2.54), (4, 2.68)], 0.7), ([(150, 1.90), (138, 2.12), (146, 2.34), (128, 2.56), (134, 2.80)], 0.8), ([(40, 0.35), (48, 0.62), (36, 0.90), (46, 1.18), (38, 1.45), (58, 1.80)], 1.0), ([(46, 1.18), (70, 1.34), (84, 1.56), (72, 2.02)], 0.7), ([(140, 0.45), (128, 0.80), (138, 1.10), (122, 1.42), (150, 1.90)], 0.6)]


def arm_detail(V, N):
    """手臂高模：肌肉之间的沟、腕上绷起来的筋、皮下血管、肘尖的皱。"""
    y = V[:, 1]; r = np.hypot(V[:, 0], V[:, 2]); a = np.degrees(np.arctan2(-V[:, 2], V[:, 0])); q = 0.14; st = _soft.sstep
    wrap = lambda d: (d + 180) % 360 - 180; ridge = lambda c, w: np.exp(-(wrap(a - c) * np.pi / 180 * q / w) ** 2)
    d = np.zeros(len(V)); fore = st(1.80, 2.05, y) * (1 - st(2.75, 3.05, y))
    for c0, c1 in ((-62, -78), (-112, -98), (18, 40), (165, 140), (-20, -46)):       # 前臂肌肉束之间的沟，往腕上收拢
        c = c0 + (c1 - c0) * np.clip((y - 1.8) / 1.3, 0, 1) + 4 * np.sin(5 * y); d -= 0.0085 * fore * ridge(c, 0.016)
    wr = st(2.30, 2.75, y) * (1 - st(3.30, 3.40, y))
    for c0, c1, h in ((78, 72, 1.0), (92, 95, 1.2), (110, 116, 0.9), (-70, -58, 0.8), (-84, -82, 1.0), (-98, -106, 0.9)):   # 腕里侧三根筋、手背一侧三根
        c = c0 + (c1 - c0) * np.clip((y - 2.4) / 0.8, 0, 1); d += wr * h * (0.0095 * ridge(c, 0.011) - 0.0040 * ridge(c, 0.024))
    up = st(0.25, 0.55, y) * (1 - st(1.35, 1.60, y))
    for c in (8, 172, -90):                                                             # 上臂两侧和背后的肌肉沟
        d -= 0.0090 * up * ridge(c + 7 * np.sin(3 * y), 0.022)
    vein = np.zeros(len(V)); X = np.stack([a * np.pi / 180 * q, y], 1); wob = 0.010 * _soft.fbm(V * 9.0, 2, 4)
    for line, h in VEINS:
        L = np.array(line, float) * [np.pi / 180 * q, 1]; best = np.full(len(V), 9.0)
        for p0, p1 in zip(L[:-1], L[1:]):
            e = p1 - p0; D = X - p0; D[:, 0] = (D[:, 0] + np.pi * q) % (2 * np.pi * q) - np.pi * q; t = np.clip((D @ e) / (e @ e), 0, 1); best = np.minimum(best, np.hypot(D[:, 0] - t * e[0] + wob, D[:, 1] - t * e[1]))
        vein = np.maximum(vein, h * np.exp(-(best / 0.0095) ** 2))
    d += 0.0100 * vein
    el = np.exp(-((y - 1.70) / 0.13) ** 2) * np.clip(V[:, 2] / np.maximum(r, 1e-6), 0, 1); d -= 0.0050 * el * np.clip(np.sin(130 * y + 5 * _soft.fbm(V * 7.0, 2, 6)), 0, 1)   # 肘尖的皱
    d += 0.0016 * _soft.fbm(V * 38.0, 3, 9)
    return d, np.clip(0.5 * vein + 0.6 * el, 0, 1)


def hand_detail(V, N):
    """手高模：手背四根扇形绷起来的筋、筋之间的凹、两条斜血管、指节上的横皱。局部：Y 朝指尖，+Z 是手背，+X 拇指一侧。"""
    x, y = V[:, 0], V[:, 1]; back = _soft.sstep(0.15, 0.6, N[:, 2]); P = np.stack([x, y], 1); st = _soft.sstep

    def near(line, w):
        L = np.array(line, float); b = np.full(len(V), 9.0)
        for p, q in zip(L[:-1], L[1:]):
            e = q - p; D = P - p; t = np.clip((D @ e) / (e @ e), 0, 1); b = np.minimum(b, np.linalg.norm(D - t[:, None] * e, axis=1))
        return np.exp(-(b / w) ** 2)
    ten = np.zeros(len(V)); gap = np.zeros(len(V))
    for x0, x1, x2, z in ((0.034, 0.088, 0.135, 0.395), (0.012, 0.030, 0.045, 0.415), (-0.012, -0.026, -0.045, 0.400), (-0.036, -0.084, -0.130, 0.372)):
        ten = np.maximum(ten, near([(x0, -0.02), (x1, 0.20), (x2, z)], 0.0100))
    for x1, x2 in ((0.060, 0.090), (0.002, 0.000), (-0.056, -0.088)):
        gap = np.maximum(gap, near([(x1 * 0.7, 0.12), (x1, 0.20), (x2, 0.36)], 0.020))
    vein = np.maximum(near([(-0.075, 0.05), (-0.050, 0.14), (-0.066, 0.22), (-0.020, 0.31)], 0.0060), near([(0.075, 0.03), (0.052, 0.13), (0.068, 0.21), (0.010, 0.29), (0.008, 0.36)], 0.0060)); wr = np.zeros(len(V)); red = np.zeros(len(V))
    for px, py in ((0.153, 0.583), (0.049, 0.624), (-0.054, 0.594), (-0.149, 0.523), (0.164, 0.692), (0.052, 0.748), (-0.060, 0.708), (-0.161, 0.613), (0.215, 0.200), (0.275, 0.335)):
        g = np.exp(-(((x - px) / 0.045) ** 2 + ((y - py) / 0.045) ** 2)); wr += g * np.clip(np.sin((y - py) * 420), 0, 1); red = np.maximum(red, g)
    for px, py in ((0.135, 0.395), (0.045, 0.415), (-0.045, 0.400), (-0.130, 0.372)):
        red = np.maximum(red, np.exp(-(((x - px) / 0.05) ** 2 + ((y - py) / 0.05) ** 2)))
    d = back * (0.0095 * ten * (1 - st(0.38, 0.43, y)) - 0.0075 * gap + 0.0045 * vein - 0.0014 * wr) + 0.0010 * _soft.fbm(V * 45.0, 3, 9)
    return d, np.clip(0.12 + 0.40 * red + 0.10 * vein * back, 0, 1)


def prepare(parts):
    if GEN:                                                       # 胳膊连手整件换掉，左右各一件；原来的三个部件不用了
        flesh, horn = parts["hand"]["lo"][2][0][0], parts["nail"]["lo"][2][0][0]
        for n in ("arm", "hand", "nail"):
            parts.pop(n)
        for s, h in GEN.items():
            parts[f"arm_{s}"] = h.part(flesh); parts |= {f"nail_{s}{(2, 3, 4, 5, 1)[b]}": q for b, q in enumerate(h.nails(horn))}
    for i in range(1, 6):
        parts[f"ring_{i}"]["lo"][2][:] = [strip_uv(p, 0.8401) for p in parts[f"ring_{i}"]["lo"][2]]
    # 环缝的肌肉：顺着缝绕筒身走的长束，粗细不一，一段鼓一段收
    def muscle(V, N):
        a = np.arctan2(-V[:, 2], V[:, 0]); z = V[:, 1]; h, U = bundles(np.clip((z + 0.05 * np.sin(4 * a + 1) + 0.025 * np.sin(9 * a) + 0.45) / 0.90, 0, 0.999), a, 5, 5, 13.0, 0.4, 0.15)
        fib = _soft.fbm(np.stack([np.cos(a) * 7, np.sin(a) * 7, U * 6.5], 1), 3, 3); fine = _soft.fbm(np.stack([np.cos(a) * 14, np.sin(a) * 14, U * 19], 1), 2, 8); d = 0.076 * h - 0.044 + 0.011 * fib + 0.004 * fine
        return d, np.clip(0.10 + 0.65 * h + 0.35 * fib, 0, 1)

    def knee(V, N):                                                # 膝窝：竖着的圆肉束
        a = np.arctan2(-V[:, 2], V[:, 0]); y = V[:, 1]; h, U = bundles((a / (2 * np.pi)) % 1.0, y, 44, 9, 7.0); fib = _soft.fbm(np.stack([U * 4.0, y * 5, 0 * y], 1), 3, 4)
        out = (N[:, 0] * V[:, 0] + N[:, 2] * V[:, 2]) > 0; return np.where(out, 0.036 * h - 0.022 + 0.004 * fib + 0.003 * np.sin(40 * y + 2 * np.sin(4 * a)) * h, 0.05), np.clip(0.10 + 0.70 * h + 0.25 * fib, 0, 1)

    def gum(sign):                                                 # 牙床：牙缝里往牙尖填一点，每颗牙根上头就是一道弧
        def fn(V, N):
            c = np.cos(2 * np.pi * V[:, 0] / 0.202); s = _soft.sstep(-0.3, 0.6, sign * N[:, 1]); return s * (0.026 if sign < 0 else 0.013) * c * _soft.sstep(1.03, 0.98, np.abs(V[:, 0])) + 0.004 * _soft.fbm(V * 11, 3, 2), np.zeros(len(V))
        return fn

    def cavity(V, N):                                              # 喉咙壁：顺着褶子走的细皱
        t = np.arctan2(-V[:, 2] + 0 * V[:, 0], V[:, 0]); return 0.012 * _soft.fbm(np.stack([V[:, 0] * 2.0, V[:, 2] * 2.0, V[:, 1] * 16.0], 1), 3, 7) + 0.004 * _soft.fbm(V * 22, 2, 5), np.clip(0.4 + 0.5 * _soft.fbm(V * 5, 2, 9), 0, 1)

    def sinew(V, N):
        a = np.arctan2(-V[:, 2], V[:, 0]) * 2.4; r = np.hypot(V[:, 0], V[:, 2]); d = 0.0045 * _soft.fbm(np.stack([a * 34, r * 34, V[:, 1] * 3.0], 1), 3, 5) + 0.0025 * _soft.fbm(np.stack([a * 90, r * 90, V[:, 1] * 6.0], 1), 2, 8)
        return d, np.clip(0.10 + 30 * d, 0, 1)
    # 肌肉圈两头的圆盘端盖看不见，先去掉，不然加密出几百万面
    for q in ("lo", "hi"):
        parts["seam_flesh"][q][2][:] = [(m, V, F[np.ptp(V[F][..., 1], axis=1) > 1e-4], uv) for m, V, F, uv in parts["seam_flesh"][q][2]]
    for n, h, fn in (("seam_flesh", 0.018, muscle), ("tendon_a", 0.009, sinew), ("tendon_b", 0.009, sinew), ("tendon_c", 0.009, sinew)):
        parts[n]["hi"][2][:] = cached_sculpt(n, parts[n]["hi"][2], h, fn)
    if not GEN:
        parts["hand"]["hi"][2][:] = cached_sculpt("hand", parts["hand"]["hi"][2], 0.006, hand_detail)
        parts["arm"]["hi"][2][:] = cached_sculpt("arm", parts["arm"]["hi"][2], 0.010, arm_detail)
    emboss(parts["seam_flesh"], muscle)
    for n, h, fn in (("knee_flesh", 0.012, knee), ("gum_up", 0.012, gum(-1)), ("gum_low", 0.012, gum(1)), ("throat", 0.020, cavity)):
        parts[n]["hi"][2][:] = cached_sculpt(n, parts[n]["hi"][2], h, fn)
    # 喉洞要一片黑：遮蔽只算半米以内，洞比这深。高模里离洞壁 16 厘米套一层挡光壳，只在烘焙时用，低模里没有
    m, V, F, uv = parts["throat_end"]["hi"][2][0]; Q, G, _ = _soft.weld(V, F); H = Q + 0.16 * _soft.vertex_normals(Q, G); G = G[(H[G][..., 1] < -1.18).all(1)]
    parts["throat_end"]["hi"][2].append((m, H, G, uv if uv is None else np.zeros((len(H), uv.shape[1]))))
    # 手臂发红的地方：肩、肘、腕；手：指节
    if not GEN:
        m, V, F, w = parts["arm"]["hi"][2][0]; y = V[:, 1]; b = lambda c, w: np.clip(1 - ((y - c) / w) ** 2, 0, 1) ** 2; r = 0.10 + 0.75 * b(1.70, 0.30) * np.clip(0.55 + V[:, 2] * 3, 0.2, 1) + 0.45 * b(0.0, 0.45) + 0.40 * b(3.25, 0.25) + 0.12 * np.asarray(w).reshape(len(V), -1)[:, 0]; parts["arm"]["hi"][2][:] = [(m, V, F, np.clip(r, 0, 1)[:, None])]
    parts["cap_rim"]["lo"][2][:] = [strip_uv(p, 99.0) for p in parts["cap_rim"]["lo"][2]]


def make():
    _gen_hand.require(GEN)
    sk = Skeleton("old_drum", {"arm_": (0, 1, 0), "finger_": (0, 1, 0)}); pl = []
    if not GEN:                                                   # 手工的手配它自己的手指关节
        for n, (a, b) in json.loads(OLD_FINGERS.read_text(encoding="utf8")).items():
            for m, k in ((n, 1), (n.replace("_l", "_r", 1), -1)):
                sk.at[m], sk.to[m] = np.array(a) * [k, 1, 1], np.array(b) * [k, 1, 1]; sk.M[m] = bone_frame(sk.at[m], sk.to[m], (0, 1, 0))
    def add(part, M, bone, **k):
        pl.append(Place(part, M, bone, **k))
    # ----- 筒圈、铆钉、纵缝 -----
    joints = {"ring_1": (2.342, 3.239), "ring_2": (0.25, 1.15), "body": (0.43, 2.71), "ring_4": (-0.10, 1.90), "ring_5": (2.445, 3.239)}
    for i, (b, z) in enumerate(RING_Z.items()):
        add(f"ring_{i + 1}", Z(z), b, atlas="barrel", group="barrel", keep=ring_keep(z)); add("rv_ends", Z(z), b, atlas="parts", group="barrel", lod_max=1, tex=1.2)
        for a, up in zip(joints[b], (1, -1)):                      # 两道缝之间的板叠在外面，铆钉跟着垫高
            add("rv_seam", Z(z) @ R("y", np.degrees(a)) @ S(1, 1, up), b, atlas="parts", group="barrel", lod_max=0)
    # 撕口照设定图：一侧三处，都是板缝上绷开的一道细口子；另一侧看不见的地方留两处
    for b, a, dz, q, w in (("ring_1", 2.342, -0.10, 0.62, 0.62), ("ring_1", 3.239, 0.02, 0.82, 0.75), ("ring_5", 3.239, 0.06, 0.60, 0.50), ("body", 0.43, 0.05, 0.70, 0.55), ("ring_4", -0.10, -0.06, 0.55, 0.50)):
        m = Z(RING_Z[b] + dz) @ R("y", np.degrees(a) + 0.4) @ T(0.020, 0, 0) @ S(1, w, q)
        add("tear_flesh", m @ T(0.012, 0, 0), b, atlas="flesh", near=0.8, group="barrel", lod_max=1)
        for f in (1, -1):
            add("tear_lip", m @ S(1, 1, f), b, atlas="parts", group="barrel", lod_max=1, tex=1.4)
    # ----- 环缝里的肉 -----
    for i, (a, b, z) in enumerate(SEAMS, 1):
        sw = seam_skin(i, a, b, z); add("seam_flesh", Z(z) @ R("y", 37 * i), b, skin=sw, atlas="flesh", group=f"seam_{i}", tex=0.8, keep=lateral)
        rng = np.random.default_rng(11); n = 12          # 四道缝同一套筋，只差转角：肉和筋各只烘一次，影子要对得上
        for k in range(n):
            p = "abcabacbabcb"[k]; f = (1, -1, 1, 1, -1, 1, -1, -1, 1, -1, 1, -1)[k]; add("tendon_" + p, Z(z) @ R("y", 37 * i + 360 * (k + 0.45 * rng.random()) / n) @ S(1, f, 0.85 + 0.35 * rng.random()), b, skin=sw, atlas="flesh", group=f"seam_{i}", lod_max=1)
    # ----- 封头 -----
    fr = Z(CAP_F); add("front_cap", fr, "ring_1", atlas="parts", group="face", keep=lambda c, n: (n[:, 2] > 0.02) | (c[:, 1] < 4.6) & (np.abs(c[:, 0]) < 1.1)); add("cap_rim", Z(CAP_F - 0.01), "ring_1", atlas="parts", group="face", keep=lambda c, n: np.hypot(c[:, 0], c[:, 1] - AXIS) > 2.439)
    for f in (1, -1):
        add("crack_flesh", fr @ S(f, 1, 1), "ring_1", atlas="flesh", near=0.8, group="face", lod_max=1)
    back = T(0, AXIS, CAP_R) @ R("y", 180) @ FRONT; add("rear_cap", back, "ring_5", atlas="parts", group="rear", keep=lambda c, n: n[:, 2] < -0.02); add("cap_rim", T(0, AXIS, CAP_R + 0.01) @ R("y", 180) @ FRONT, "ring_5", atlas="parts", group="rear")
    h = back @ T(0, 0.52, 0.55)                                    # 人孔偏下
    add("rear_hatch", h, "ring_5", atlas="parts", group="rear", keep=lambda c, n: n[:, 2] < 0.5); add("hatch_bar", h @ T(0, 0.095, 0) @ R("y", 24), "ring_5", atlas="parts", group="rear"); add("hatch_bolt", h, "ring_5", atlas="parts", group="rear", lod_max=1)
    # ----- 炉门嘴 -----
    add("mouth_frame", fr, "ring_1", atlas="parts", group="face"); add("mouth_lintel", fr, "ring_1", atlas="parts", group="face"); add("lintel_bolt", fr, "ring_1", atlas="parts", group="face", lod_max=1)
    add("gum_up", fr, "gum_up", atlas="flesh", near=0.8, group="face"); add("gum_low", fr, "gum_low", atlas="flesh", near=0.8, group="face")
    add("throat", fr, "ring_1", atlas="flesh", near=0.8, group="face", tex=0.6, keep=lambda c, n: (n[:, 0] * c[:, 0] + n[:, 1] * (c[:, 1] - AXIS + 1.39)) / np.maximum(np.hypot(c[:, 0], c[:, 1] - AXIS + 1.39), 1e-3) < 0.35 + 0.8 * (n[:, 2] > 0)); add("throat_end", fr, "ring_1", atlas="flesh", near=0.8, group="face", tex=0.2, keep=lambda c, n: (n[:, 0] * c[:, 0] + n[:, 1] * (c[:, 1] - AXIS + 1.39) < 0.01) & (n[:, 2] > -0.5)); add("uvula", fr, "ring_1", atlas="flesh", near=0.8, group="face")
    zt = lambda y: CAP_F + y
    add("tongue", fr, "tongue_1", atlas="flesh", near=1.0, group="face", skin=chain_skin(["tongue_1", "tongue_2", "tongue_3"], [(0, 3.2, zt(-1.0)), (0, 3.2, zt(-0.35)), (0, 3.2, zt(0.10)), (0, 3.2, zt(0.55))], (0.22, 0.18)))
    rng = np.random.default_rng(7)
    for row, n in (("up", 10), ("low", 10)):
        for i in range(n):
            u = (i + 0.5) / n - 0.5; x = 2.02 * u; c = np.cos(np.pi * u); q = 0.985 + 0.03 * rng.random(); j = np.clip(rng.normal(0, 0.8, 3), -1.4, 1.4); p = "tooth_a"
            y, z = (AXIS - 0.468 - 0.022 * c, 0.435 + 0.06 * c) if row == "up" else (AXIS - 1.980 - 0.185 * c, 0.425 + 0.06 * c)
            m = T(x, y, CAP_F + z) @ R("y", 14 * u + j[0]) @ R("z", j[1] + (0 if row == "up" else -16 * u)) @ R("x", (180 if row == "up" else 0) + j[2]) @ S(q, q * (1.0 if row == "up" else 1.04), q)
            add(p, m, f"gum_{row}", atlas="parts", group="teeth", variant=i % 3, tex=1.5, lod_max=2, near=-1)      # 单独一组：三种牙各只烘一次，舌头和牙床的影子不能印进去
    for s, x in SIDES.items():
        d = sk.M[f"door_{s}"] @ S(x, 1, 1) @ FRONT
        for p in ("door_plate", "door_rim", "door_panel", "door_handle", "door_hinge"):
            add(p, d, f"door_{s}", atlas="parts", group="door", touch=0.6 if p == "door_handle" else 0.0)
        add("door_rivet", d, f"door_{s}", atlas="parts", group="door", lod_max=1); add("hinge_seat", d, "ring_1", atlas="parts", group="face")
        # 压力表：架在门框外侧
        g = sk.M[f"needle_{s}"] @ T(0, 0, -0.02) @ FRONT
        for p in ("gauge_case", "gauge_stem"):
            add(p, g, "ring_1", atlas="parts", group="face", tex=1.2)
        add("gauge_face", g, "ring_1", atlas="parts", group="gauge", tex=1.6); add("gauge_tick", g, "ring_1", atlas="parts", group="gauge", tex=1.5, lod_max=1); add("gauge_tick_s", g, "ring_1", atlas="parts", group="gauge", tex=1.5, lod_max=0)
        add("gauge_red", g, "ring_1", atlas="parts", group="gauge", tex=1.5, lod_max=1); add("gauge_needle", g @ R("y", 75), f"needle_{s}", atlas="parts", group="gauge", tex=1.5); add("gauge_glass", g, "ring_1", atlas="parts", group="gauge")
    # ----- 七只观察窗 -----
    for e in ["eye_c"] + [f"eye_{s}{k}" for s in SIDES for k in (1, 2, 3)]:
        p = sk.at[e]; x, y = p[0], p[1] - AXIS; zc = CAP_F + 0.55 * (1 - (x * x + y * y) / 6.1) ** 0.56; m = T(p[0], p[1], zc + 0.035) @ R("y", 9 * x) @ R("x", -7 * y) @ FRONT
        add("port_meat", T(*p) @ FRONT, "ring_1", atlas="flesh", group="eye", tex=1.6)
        for q in ("port_ring", "port_screw", "port_glass"):
            add(q, m, "ring_1", atlas="parts", group="face", tex=1.8, lod_max=0 if q == "port_screw" else 9)
        add("eyeball", T(*p), e, atlas="flesh", group="eye", tex=2.0, uv_r=0.128)
        for f in (1, -1):
            add("eyelid", T(*p) @ R("x", -66 if f > 0 else 62) @ S(1, f, 1) @ FRONT, e.replace("eye", "lid") if f > 0 else "ring_1", atlas="flesh", group="eye", tex=1.5)
    # ----- 手 -----
    for s, x in SIDES.items():
        up = [f"arm_{s}_{k}" for k in ("slide", "upper", "fore", "hand")]; A = sk.M[up[1]]; m = A @ S(x, 1, 1); a0 = sk.at[up[1]]; d = A[:3, 1]
        chain = chain_skin(up, [a0 - d * 2.0, a0, sk.at[up[2]], sk.at[up[3]], sk.to[up[3]]], (0.28, 0.27, 0.10))
        if GEN:
            g = sk.M[up[3]] @ (_gen_hand.C_L if s == "l" else _gen_hand.C_R); add(f"arm_{s}", g, up[1], atlas="arms", group=f"arm_{s}", skin=gen_skin(sk, s, g, chain))
            for f in range(1, 6):
                add(f"nail_{s}{f}", g, f"finger_{s}{f}_3", atlas="flesh", group=f"arm_{s}", tex=1.5, near=-1, lod_max=1)
            continue
        add("arm", m @ S(1.18, 1, 1.18), up[1], atlas="flesh", group="arm", skin=chain)
        add("hand", sk.M[up[3]] @ S(x * 1.25, 1.25, 1.25), up[3], atlas="flesh", group="hand", tex=1.5, skin=hand_skin(sk, s))
        for f in range(1, 6):
            n = f"finger_{s}{f}_3"; q = 1.05 * (1.02, 1.0, 1.05, 0.98, 0.85)[f - 1]; r = 1.25 * (0.0402, 0.0378, 0.0389, 0.0371, 0.0330)[f - 1]
            add("nail", sk.M[n] @ T(0, 1.25 * (0.030, 0.046, 0.050, 0.046, 0.038)[f - 1], r) @ S(x * q, q, q) @ R("x", 0), n, atlas="flesh", group="hand", tex=1.5, near=-1, lod_max=1)
    # ----- 腿 -----
    for s, x in SIDES.items():
        for n in (1, 2):
            th, sh, bt = (sk.M[f"leg_{s}{n}_{k}"] @ S(-x, 1, 1) for k in ("thigh", "shin", "boot")); ring = "ring_1" if n == 1 else "ring_5"; b = f"leg_{s}{n}_"; hp = sk.at[b + "thigh"]
            add("hip_flange", T(x * 2.075, AXIS - 1.40, hp[2]) @ S(x, 1, 1) @ R("z", -34) @ R("z", -90), "body", atlas="parts", group="leg"); add("hip_bolt", T(x * 2.075, AXIS - 1.40, hp[2]) @ S(x, 1, 1) @ R("z", -34) @ R("z", -90), "body", atlas="parts", group="leg", lod_max=1)
            add("hip_ball", th, b + "thigh", atlas="parts", group="leg")
            for p in ("thigh", "thigh_lip", "thigh_strap", "thigh_rivet"):
                add(p, th, b + "thigh", atlas="parts", group="leg", lod_max=1 if "rivet" in p else 9)
            for p in ("knee", "knee_lip_a", "knee_lip_b", "knee_pin", "shin", "shin_lip", "shin_strap", "shin_rivet"):
                add(p, sh, b + "shin", atlas="parts", group="leg", lod_max=1 if "rivet" in p else 9)
            y = th[:3, 1] + sh[:3, 1]; k = bone_frame(sk.at[b + "shin"], sk.at[b + "shin"] + y, (0, 0, 1)) @ S(-x, 1, 1)
            add("knee_flesh", k, b + "thigh", blend=(b + "shin", -0.26, 0.26), atlas="flesh", near=0.8, group="leg", keep=lambda c, nn, o=sk.at[b + "shin"]: (nn * (c - o) * [1, 0, 1]).sum(1) > 0)
            add("ankle", bt, b + "shin", blend=(b + "boot", -0.16, 0.02), atlas="flesh", near=0.8, group="leg"); add("boot", bt, b + "boot", atlas="parts", group="leg", keep=lambda c, nn: nn[:, 1] > -0.95)
    # ----- 侧阀 -----
    for s, x in SIDES.items():
        for n, b in ((1, "ring_2"), (2, "body"), (3, "ring_4")):
            m = sk.M[f"valve_{s}{n}"] @ S(x, 1, 1) @ FRONT
            for p in ("valve_pipe", "valve_foot", "valve_body", "valve_vent"):
                add(p, m, b, atlas="parts", group="valve", tex=1.2)
            add("valve_wheel", m, f"valve_{s}{n}", atlas="parts", group="wheel", tex=1.4, touch=0.9)
    # ----- 顶上 -----
    cap = sk.M["cap"]; add("cap_dome", cap @ S(1.10, 1.03, 1.10), "cap", atlas="parts", group="cap", keep=lambda c, n: n[:, 1] > -0.9); add("cap_saddle", cap @ S(1.10, 1, 1.10), "body", atlas="parts", group="barrel")
    for k in range(8):
        m = cap @ R("y", -45 * k) @ T(0.88, 0.255, 0); add("cap_lug", m, "cap", atlas="parts", group="cap"); add("cap_bolt", m, f"bolt_{k + 1}", atlas="parts", group="cap")
    for k in (1, 2, 3):
        p = sk.at[f"whistle_{k}"]; add(f"whistle_{k}", T(p[0], 7.38, p[2]) @ R("y", 20 * (k - 2)), f"whistle_{k}", atlas="parts", group="barrel", tex=1.3)
    st = T(*sk.at["stack"]) @ T(0, 0.05, 0); add("stack", st, "stack", atlas="parts", group="stack", keep=lambda c, n: (np.hypot(c[:, 0], c[:, 2] + 3.68) > 0.11) & (n[:, 1] > -0.95)); add("stack_saddle", st, "ring_5", atlas="parts", group="barrel"); add("stack_bolt", st, "ring_5", atlas="parts", group="barrel", lod_max=1)
    add("stack_hinge", sk.M["stack_lid"], "stack", atlas="parts", group="stack"); add("stack_lid", sk.M["stack_lid"] @ T(0, 0.03, 0), "stack_lid", atlas="parts", group="lid")
    # ----- 肚子底下 -----
    mid = Z(0)
    for p in ("ash_frame", "ash_throat", "ash_bolt"):
        add(p, mid, "body", atlas="flesh" if p == "ash_throat" else "parts", group="barrel", lod_max=1 if p == "ash_bolt" else 9)
    add("ash_plate", sk.M["ash_door"] @ FRONT, "ash_door", atlas="parts", group="ash"); add("ash_pin", sk.M["ash_pin"] @ FRONT, "ash_pin", atlas="parts", group="ash", touch=0.5); add("pin_seat", sk.M["ash_pin"] @ FRONT, "body", atlas="parts", group="barrel")
    for b, z in RING_Z.items():
        if b != "body":
            add("belly_rib", Z(z), b, atlas="parts", group="barrel"); add("rib_rivet", Z(z), b, atlas="parts", group="barrel", lod_max=1); add("drain", Z(z + (0.42 if z > 0 else -0.42)) @ R("y", 0), b, atlas="parts", group="barrel", lod_max=1)
        for a in (-26, 26) if b == "body" else (-13, 13, -29, 29):
            m = Z(z) @ R("y", a) @ T(0, 0, 2.505)
            add("belly_tube", m, b, atlas="parts", group="barrel")
            for e in (-0.36, 0.30):
                add("tube_clip", m @ T(0, e, 0), b, atlas="parts", group="barrel", lod_max=1)
    w = {n: m for n, m in sk.M.items()}
    sockets = {"mouth": ("ring_1", T(0, 3.55, 5.58)), "steam_stack": ("stack", T(0, 10.4, -3.68)), "ash": ("body", T(0, 2.3, 0)), "ground_belly": ("root", T(0, 0, 0))}
    for i, (a, b, z) in enumerate(SEAMS, 1):
        sockets[f"seam_{i}"] = (b, T(0, AXIS, z))
    for s, x in SIDES.items():
        for n, b in ((1, "ring_2"), (2, "body"), (3, "ring_4")):
            sockets[f"vent_{s}{n}"] = (b, w[f"valve_{s}{n}"] @ T(-x * 0.44, -0.38, 0) @ R("x", 90))
        sockets[f"palm_{s}"] = (f"arm_{s}_hand", w[f"arm_{s}_hand"] @ T(0, 0.31, -0.08 if GEN else -0.10))
        for n in (1, 2):
            sockets[f"foot_{s}{n}"] = (f"leg_{s}{n}_foot", w[f"leg_{s}{n}_foot"])
    notes = {"forward": "+Z", "up": "+Y", "units": "m", "rest": "手臂伸直在外面（炉门关着时要先让 arm_*_slide 沿手臂方向退 4.2 米，不然穿门）、炉门关着、眼皮睁开、烟囱盖合着、环缝开着 0.34 米（设定图的样子）；合拢：ring_2 沿 z -0.34、ring_1 再 -0.34、ring_4 +0.34、ring_5 再 +0.34"}
    return Asset("old_drum", sk.bones(), pl, prepare=prepare, sockets=sockets, rig_notes=notes, clips={"drum_show": (8.0, 30, show(sk))}, cage=0.05, micro=0.03, lods=(0.36, 0.13, 0.04), lod_err=(0.02, 0.05, 0.14))


def measure(geo):
    """检查用：名字 -> (量出来的, 设计值, 允许误差)，米。"""
    P = np.concatenate([g[0] for g in geo if any(n in g[5]["name"] for n in ("iron_cast", "copper", "brass"))]); r = np.concatenate([g[0] for g in geo if "copper" in g[5]["name"]]); lo = P[:, 1].min()
    return {"全长（不含手）": (np.ptp(P[:, 2]), 11.2, 0.4), "烟囱顶高": (P[:, 1].max() - lo, 10.4, 0.15), "筒身直径": (np.ptp(r[np.abs(r[:, 2]) < 0.6][:, 0]), 5.04, 0.12), "脚底": (lo, 0.0, 0.02)}


def compare(k):
    """和设定图 10 同机位并排：正面、侧面，和几处局部。"""
    hips = {"arm_": (0, 1, 0), "finger_": (0, 1, 0)}
    F = (10, (153, 173, 882, 1349), (3.55, 7.61, 30), (0, 5.304, 0.28), 7.68 * 1176 / 729, concept_pose); S_ = (10, (851, 157, 2149, 1360), (-33, 7.51, 1.31), (0, 5.2, 1.31), 14.43 * 1203 / 1298, concept_pose)
    for name, v, part, scale in (("front", F, (0, 0, 1, 1), 1.1), ("face", F, (0.06, 0.30, 0.94, 0.80), 1.9), ("mouth", F, (0.15, 0.56, 0.75, 0.96), 2.6), ("side", S_, (0, 0, 1, 1), 1.1), ("seam", S_, (0.05, 0.28, 0.60, 0.72), 2.0)):
        same_view(k, "old_drum", name, *v, part=part, scale=scale, hips=hips)
