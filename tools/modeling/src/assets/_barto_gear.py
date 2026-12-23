"""巴尔托身上的皮件：系带工装靴、宽腰带和工具包、露背露指手套连里面的手。照 images/final/char_barto.jpg。
只管这几件的摆放、蒙皮和高模雕刻；骨架、握姿全在 _barto_rig.py。形体在 src/sculta/barto_gear/。身体（barto.py）这样并进去：
    Asset(..., extra=("barto_gear",))；pl += _barto_gear.places(骨架里没有别的要改)；prepare 里加一句 _barto_gear.carve(parts)"""
import hashlib
import inspect
import pickle
import time

import numpy as np

from pipeline.assemble import Place
from pipeline.places import ROOT
from pipeline.xf import R, S, T, apply

from . import _barto_rig as rig
from . import _soft as soft
from ._soft import fbm, sstep

WAIST = (0.226, 0.156)                 # 裤腰外轮廓的半宽、半深（超椭圆 e = 0.85）；和 gear_belt.sculta 的 AX、AY 一致
BELT_Y = 1.022
FOOT_YAW = 3.0                         # 脚尖往外撇几度，跟着骨架的踝到前掌
CUFF = 0.0955                          # 护腕顶在腕往肘多远
# 鞋眼：位置、法线（左靴局部），贴着靴面量出来的
EYELETS = [
    (-0.0185, 0.09949, 0.11856, -0.2011, 0.9553, 0.2166), (0.0185, 0.10036, 0.11889, 0.1197, 0.9701, 0.2113),
    (-0.019, 0.10503, 0.09839, -0.2572, 0.9204, 0.2944), (0.019, 0.10644, 0.09924, 0.1179, 0.9361, 0.3314),
    (-0.02, 0.11302, 0.0813, -0.34, 0.7665, 0.5449), (0.02, 0.11432, 0.0827, 0.242, 0.8068, 0.539),
    (-0.021, 0.12966, 0.06493, -0.4715, 0.4499, 0.7585), (0.021, 0.13022, 0.06603, 0.4041, 0.5001, 0.7659),
    (-0.022, 0.15626, 0.05712, -0.4714, -0.0441, 0.8808), (0.022, 0.15627, 0.05727, 0.4684, -0.0196, 0.8833),
    (-0.023, 0.19334, 0.06267, -0.4178, -0.2195, 0.8816), (0.023, 0.19334, 0.06267, 0.4178, -0.2195, 0.8816),
    (-0.024, 0.23107, 0.07197, -0.3959, -0.2276, 0.8896), (0.024, 0.23107, 0.07197, 0.3959, -0.2276, 0.8896),
    (-0.025, 0.2685, 0.08212, -0.392, -0.2577, 0.8831), (0.025, 0.2685, 0.08212, 0.392, -0.2577, 0.8831),
    (-0.026, 0.30591, 0.09205, -0.3939, -0.2289, 0.8902), (0.026, 0.30591, 0.09205, 0.3938, -0.2289, 0.8902),
]
ORDER = ("pinky", "ring", "middle", "index")
FX, FY, FL, FR = (np.array([v(rig.FINGER[n]) for n in ORDER]) for v in (lambda f: f[0][0], lambda f: f[0][1], lambda f: f[1], lambda f: f[2]))
OPEN = np.array([0.1355, 0.1455, 0.1500, 0.1445])      # 手套指口在哪，和 gear_hand.sculta 的 tub 一致
finger_of = lambda x: np.searchsorted((FX[1:] + FX[:-1]) / 2, x)
THUMB = np.array(rig.THUMB); T_END = np.array([0.0842, 0.0915, -0.0334])       # 手套拇指口的中心


def flip(s):
    return S(rig.SIDES[s], 1, 1)


def hand_at(s):
    return rig.hand_frame(s) @ flip(s)


def boot_at(s):
    return flip(s) @ T(rig.ANKLE[0], 0, rig.ANKLE[2]) @ R("y", FOOT_YAW)


# ===== 蒙皮：收静止姿势的世界坐标 =====
def hand_skin(s):
    """掌、四指三节一起弯、拇指三节；护腕归小臂的扭转骨。"""
    inv = np.linalg.inv(hand_at(s)); names = [f"arm_{s}_twist", f"arm_{s}_hand", *[f"fingers_{s}_{k}" for k in (1, 2, 3)], *[f"thumb_{s}_{k}" for k in (1, 2, 3)]]
    J = THUMB; k0 = rig.KNUCKLE[1]; k1 = k0 + rig.PHALANX[0]; k2 = k1 + rig.PHALANX[1]; seg = np.linalg.norm(np.diff(J, axis=0), axis=1)

    def fn(P):
        q = apply(inv, P); x, y = q[:, 0], q[:, 1]; W = np.zeros((len(P), 8)); fore = sstep(0.012, -0.040, y)
        # 拇指：沿拇指中线量走到第几节；掌和拇指在虎口斜着分
        best = np.full(len(P), 9.0); along = np.zeros(len(P)); at = 0.0
        for i in range(3):
            d = (J[i + 1] - J[i]) / seg[i]; t = (q - J[i]) @ d; tc = np.clip(t, 0 if i else -0.03, seg[i] if i < 2 else 0.05); r = np.linalg.norm(q - J[i] - tc[:, None] * d, axis=1); m = r < best; best = np.where(m, r, best); along = np.where(m, at + tc, along); at += seg[i]
        web = 0.740 * (x - 0.0605) - 0.673 * (q[:, 2] + 0.0118) - 0.268 * (y - 0.070); wide = 0.003 + 0.029 * sstep(0.080, 0.054, y); th = sstep(-wide, wide, web + 0.004 * sstep(0.08, 0.05, y)) * sstep(-0.018, 0.046, along) * (1 - sstep(0.040, 0.056, best))
        a = sstep(seg[0] - 0.012, seg[0] + 0.012, along); b = sstep(seg[0] + seg[1] - 0.010, seg[0] + seg[1] + 0.010, along); W[:, 5] = th * (1 - a); W[:, 6] = th * a * (1 - b); W[:, 7] = th * a * b
        f = sstep(k0 - 0.010, k0 + 0.017, y) * (1 - th); g = sstep(k1 - 0.009, k1 + 0.009, y); h = sstep(k2 - 0.007, k2 + 0.007, y); W[:, 2] = f * (1 - g); W[:, 3] = f * g * (1 - h); W[:, 4] = f * g * h
        rest = 1 - W[:, 2:].sum(1); W[:, 0] = rest * fore; W[:, 1] = rest * (1 - fore); return names, W
    return fn


def boot_skin(s):
    inv = np.linalg.inv(boot_at(s)); names = [f"leg_{s}_shin", f"leg_{s}_boot", f"leg_{s}_toe"]; ball = rig.BALL[2] - rig.ANKLE[2]

    def fn(P):
        q = apply(inv, P); a = sstep(0.085, 0.180, q[:, 1] - 0.35 * np.clip(q[:, 2], 0, 0.08)); t = sstep(ball - 0.024, ball + 0.024, q[:, 2]) * (1 - a); return names, np.stack([a, 1 - a - t, t], 1)
    return fn


def oval(deg, y=BELT_Y, out=0.0):
    """腰带外面一点：从正前往左（+X）转 deg 度的地方，+Z 朝外。"""
    t = np.radians(deg); u = np.array([np.sin(t), np.cos(t)]); p = np.sign(u) * np.abs(u) ** 0.85 * WAIST; n = np.sign(u) * np.abs(u) ** 1.15 / WAIST; n /= np.linalg.norm(n)
    return T(p[0] + n[0] * out, y, p[1] + n[1] * out) @ R("y", np.degrees(np.arctan2(n[0], n[1])))


# ===== 摆放 =====
def places(atlas="gear", hands="gear"):
    """atlas 放靴子、腰带，hands 放手和手套；身体那边想怎么分就怎么填。左右共用一份贴图。"""
    pl = []

    def put(part, M, bone, group, at=atlas, **k):
        pl.append(Place(part, M, bone, group=group, atlas=at, **k))
    for s in rig.SIDES:
        h, b = hand_at(s), boot_at(s); sk, bs = hand_skin(s), boot_skin(s); H, L = f"arm_{s}_hand", f"leg_{s}_boot"; inv = np.linalg.inv(h)
        put("glove", h, H, "glove", hands, skin=sk, tex=1.2, mask=wear_glove); put("hand_skin", h, H, "glove", hands, skin=sk, tex=1.2, keep=bare(inv)); put("glove_strap", h, H, "glove", hands, skin=sk, mask=wear(0.35))
        put("glove_snap", h @ T(-0.014, -0.017, 0.0505) @ R("y", -15) @ R("x", 78), H, "glove", hands, skin=sk, tex=1.2, touch=0.6, lod_max=1)
        put("boot_upper", b, L, "boot", skin=bs, mask=wear_boot); put("boot_welt", b, L, "boot", skin=bs, tex=0.8, mask=wear(0.5)); put("boot_sole", b, L, "boot", skin=bs, tex=0.7); put("boot_lace", b, L, "lace", skin=bs, tex=0.8, lod_max=1)
        for x, y, z, *n in EYELETS:
            put("boot_eyelet", b @ stand((x, y, z), n), L, "lace", skin=bs, touch=0.3, lod_max=0)
    B = lambda part, M, bone="pelvis", **k: put(part, M, bone, "belt", **k); front = T(0.0, BELT_Y, WAIST[1] + 0.0078)
    B("belt", T(0, BELT_Y, 0), mask=wear(0.35), keep=lambda c, n: (c * n * [1, 0, 1]).sum(1) > -0.02); B("belt_tail", T(0, BELT_Y, 0), mask=wear(0.6)); B("belt_keeper", oval(-21, out=0.0100), mask=wear(0.5)); B("belt_buckle", front, touch=0.7, tex=1.1); B("belt_prong", front, touch=0.7)
    for kind, deg, bone, drop, tilt in (("big", -57, "pouch_r", 0.020, 2), ("slim", -97, "pouch_r", 0.014, -3), ("slim", 55, "pouch_l", 0.016, -2)):
        M = oval(deg, BELT_Y - drop, 0.0070) @ R("z", tilt); v = int(deg > 0); deep = 0.0560 if kind == "big" else 0.0480
        B(f"pouch_{kind}", M, bone, variant=v, mask=wear(0.3)); B(f"flap_{kind}", M, bone, variant=v, mask=wear(0.6)); B("pouch_stud", M @ T(0, 0.006, deep + 0.0063) @ R("x", 90), bone, touch=0.6, tex=1.2, lod_max=1)
    m = oval(127, BELT_Y - 0.010, 0.0095); B("hook_hanger", m); B("hook_ring", m @ T(0, -0.038, 0.004) @ R("x", -8), touch=0.5)
    return pl


def stand(p, n):
    """把 +Y 朝外的小件立在一点上。"""
    n = np.asarray(n, float); n = n / np.linalg.norm(n); x = np.cross(n, [0, 0, 1.0]) if abs(n[2]) < 0.9 else np.cross([1.0, 0, 0], n); x /= np.linalg.norm(x); m = np.eye(4); m[:3, 0] = x; m[:3, 1] = n; m[:3, 2] = np.cross(x, n); m[:3, 3] = p; return m


def bare(inv):
    """里面的手只留露出来的和往里一点：手背的洞、四指前半截、拇指前半截。"""
    d = (THUMB[2] - THUMB[1]) / np.linalg.norm(THUMB[2] - THUMB[1])

    def keep(c, n):
        q = apply(inv, c); hole = (np.hypot(q[:, 0] / 0.0275, (q[:, 1] - 0.050) / 0.0265) < 2.3) & (q[:, 2] > 0.010) & (q[:, 1] < 0.108); tip = (q[:, 0] < 0.0685) & (q[:, 1] > OPEN[finger_of(q[:, 0])] - 0.012); thumb = (q[:, 0] > 0.0600) & ((q - T_END) @ d > -0.014) & (q[:, 2] < -0.008); return hole | tip | thumb
    return keep


# ===== 遮罩 B：常磨的地方。R、G、A 不动 =====
def wear(k):
    """棱角和零散几块磨得浅。"""
    def fn(P, m):
        m = m.copy(); m[:, 2] = np.clip(m[:, 2] + k * sstep(0.52, 0.80, m[:, 0]) + 0.35 * k * sstep(0.10, 0.45, fbm(P * 38, 3, 401)), 0, 1); return m
    return fn


def wear_boot(P, m):
    m = wear(0.45)(P, m); toe = sstep(0.175, 0.235, P[:, 2]) * sstep(0.03, 0.07, P[:, 1]); heel = sstep(-0.045, -0.062, P[:, 2]) * sstep(0.09, 0.04, P[:, 1]); m[:, 2] = np.clip(m[:, 2] + (0.75 * toe + 0.4 * heel) * (0.65 + 0.7 * fbm(P * 45, 3, 402)), 0, 1); return m


def wear_glove(P, m):
    """握把磨亮的掌心、指节；虎口那道缝摊开时很窄，烘出来的遮蔽太黑，提亮。"""
    m = wear(0.40)(P, m); grip = sstep(-0.012, -0.024, P[:, 2]) * sstep(0.02, 0.05, P[:, 1]); kn = np.exp(-((P[:, 1] - 0.104) / 0.012) ** 2) * sstep(0.008, 0.02, P[:, 2]); web = 0.740 * (P[:, 0] - 0.0605) - 0.673 * (P[:, 2] + 0.0118) - 0.268 * (P[:, 1] - 0.070); m[:, 1] = np.maximum(m[:, 1], 0.72 * sstep(0.011, 0.006, np.abs(web)) * sstep(0.058, 0.068, P[:, 1])); m[:, 2] = np.clip(m[:, 2] + (0.55 * grip + 0.5 * kn) * (0.7 + 0.6 * fbm(P * 45, 3, 403)), 0, 1); return m


# ===== 高模雕刻。坐标是部件自己的，+Y 向上；返回（沿法线推多少米，离缝线卷边多近 0–1） =====
class Leather:
    """一块皮：先铺旧皮的起伏，再往上走线、卷边、压褶。d 是推多少，a 是缝线和卷边附近（进遮罩 A）。"""

    def __init__(self, P, seed, amp=1.0):
        # 用旧了的厚皮：软的起伏、很少几道折痕。细皮纹归材质库
        self.P = P; self.seed = seed; w = fbm(P * 30, 2, seed); q = P + 0.007 * np.stack([fbm(P * 40, 2, seed + 1), fbm(P * 40, 2, seed + 2), 0 * w], 1); cr = np.exp(-(fbm(q * 17, 2, seed + 3) / 0.040) ** 2) * sstep(0.14, 0.42, fbm(P * 11, 2, seed + 4))
        self.d = amp * (0.0009 * w + 0.0010 * fbm(P * 12, 2, seed + 5) - 0.0004 * cr); self.a = np.zeros(len(P)); self.w = w

    def stitch(self, d, s, on=1.0, pitch=0.0066, w=0.0010, gap=None):
        """一道明线：d 离线多远，s 沿线走多远。压下去一条浅沟，沟里一针一针鼓起来。gap 是双线的间距。"""
        if gap:
            self.stitch(d - gap / 2, s, on, pitch, w); return self.stitch(d + gap / 2, s + pitch / 2, on, pitch, w)
        u = np.abs((s / pitch) % 1.0 - 0.5) * 2; self.d += on * (-0.00060 * np.exp(-(d / (1.9 * w)) ** 2) + 0.00115 * np.exp(-(d / w) ** 2) * sstep(0.92, 0.62, u)); self.a = np.maximum(self.a, on * sstep(0.013, 0.001, np.abs(d))); return self

    def step(self, d, h=0.0011, on=1.0, soft_=0.0007):
        """上面压着一层：d > 0 的那边高出 h。"""
        self.d += on * h * sstep(-soft_, soft_, d); self.a = np.maximum(self.a, on * sstep(0.010, 0.001, np.abs(d))); return self

    def fold(self, s, n, amp, on):
        """弯折处的褶：s 米，每米 n 道。有深有浅，断断续续，不排成梳子。"""
        P, k = self.P, self.seed; u = s * n + 1.9 * fbm(P * 15, 2, k + 20); g = 0.25 + 0.75 * sstep(-0.18, 0.30, fbm(P * 21, 2, k + 21)); self.d += on * amp * g * (soft.soft_folds(u, 1.25) + 0.45); return self


def in_web(P):
    """虎口那道槽的里面和口沿，1 在里面。"""
    d = 0.740 * (P[:, 0] - 0.0605) - 0.673 * (P[:, 2] + 0.0118) - 0.268 * (P[:, 1] - 0.070); return sstep(0.0095, 0.0055, np.abs(d)) * sstep(0.060, 0.067, P[:, 1]) * sstep(0.110, 0.098, P[:, 1])


def carve_glove(P, N):
    x, y, z = P.T; k = Leather(P, 201); back = sstep(-0.1, 0.5, N[:, 2]) * (z > 0); palm = sstep(0.1, 0.6, -N[:, 2]) * (z < 0); a = np.arctan2(x, z); f = finger_of(x)
    dx, dy = x / 0.0275, (y - 0.050) / 0.0265; r = (np.hypot(dx, dy) - 1) * 0.027; g = np.arctan2(dy, dx) * 0.031; k.step(0.0068 - r, 0.0013, back); k.stitch(r - 0.0040, g, back)                # 手背的洞：一圈翻边
    out = y > -CUFF + 0.0012; k.step(-CUFF + 0.0165 - y, 0.0015, out); k.stitch(y + CUFF - 0.0125, a * 0.080, out); k.stitch(y + CUFF - 0.0215, a * 0.078, out)                                      # 护腕口的包边
    k.fold(y, 62, 0.0028, np.exp(-((y - 0.010) / 0.014) ** 2)); k.fold(y, 45, 0.0020, np.exp(-((y + 0.050) / 0.012) ** 2))
    o = OPEN[f] - y; fin = ((y > 0.114) & (x < 0.0685)).astype(float); u = np.arctan2(x - FX[f], z) * 0.0185; k.step(0.0088 - o, 0.0008, fin); k.stitch(o - 0.0060, u, fin, 0.0054, 0.0009)               # 指口
    ax = (THUMB[1] - THUMB[0]) / np.linalg.norm(THUMB[1] - THUMB[0]); q = P - THUMB[0]; s = q @ ax - 0.020; rr = np.linalg.norm(q - (q @ ax)[:, None] * ax, axis=1); near = sstep(0.046, 0.032, rr) * (x > 0.022); k.step(s, 0.0010, near); k.stitch(s - 0.0036, np.arctan2(z + 0.02, x - 0.045) * 0.028, near)      # 拇指根的拼缝
    ax = (THUMB[2] - THUMB[1]) / np.linalg.norm(THUMB[2] - THUMB[1]); e = (P - T_END) @ ax; th = ((x > 0.0620) & (y > 0.066) & (z < 0.004)).astype(float); k.step(e + 0.0088, 0.0008, th); k.stitch(e + 0.0060, np.arctan2(z + 0.0334, x - 0.084) * 0.021, th, 0.0054, 0.0009)
    px, py = np.abs(x - 0.002) - 0.044, np.abs(y - 0.064) - 0.032; o = np.maximum(px, py) + 0.35 * np.maximum(0, np.minimum(px, py) + 0.014); k.step(-o, 0.0011, palm); k.stitch(o + 0.0038, np.where(px > py, y, x), palm)      # 掌心补的耐磨皮
    kn = back * np.exp(-((y - 0.112) / 0.0085) ** 2) * (x < 0.0685); k.fold(y, 120, 0.0016, kn)
    g = 1 - in_web(P); return k.d * (0.25 + 0.75 * g), k.a * g                    # 虎口的槽里不走线、不压褶，只留一点皮的起伏


def carve_skin(P, N):
    """露出来的手：指节的横纹、指甲、手背的筋和血管、指节和指肚发红。"""
    x, y, z = P.T; f = finger_of(x); back = sstep(-0.05, 0.55, N[:, 2]); w = fbm(P * 40, 2, 221); d = 0.0004 * w; red = 0.18 + 0.22 * w; L = FL[f]; s = y - FY[f]; on = (s > 0) & (x < 0.0685); wide = FR[f] / 0.0125; w2 = fbm(P * [60, 160, 60], 2, 222)
    for j, a in ((L[:, 0], 0.0013), (L[:, 0] + L[:, 1], 0.0009)):
        k = np.exp(-((s - j) / 0.0066) ** 2); d += on * k * (back * a * (0.8 * soft.soft_folds((s - j) * 210 + 1.5 * w + 0.6 * w2, 1.6) + 0.65) - (1 - back) * 0.0009 * np.exp(-((s - j + 0.0012 * w) / 0.0013) ** 2)); red = np.maximum(red, 0.65 * k * on * (0.45 + 0.55 * back))
    u = L.sum(1) - s; c = np.abs(x - FX[f]); nail = on * sstep(0.0196, 0.0180, u + 90 * (x - FX[f]) ** 2 * 0.25) * sstep(0.0022, 0.0034, u) * sstep(0.30, 0.55, N[:, 2]) * sstep(0.0080 * wide, 0.0068 * wide, c); rim = on * back * np.exp(-((u - 0.0202) / 0.0014) ** 2) * (c < 0.0078 * wide); d = d * (1 - nail) - 0.0009 * nail + 0.0006 * rim; red = np.maximum(red, 0.60 * on * sstep(0.022, 0.006, u)) * (1 - 0.7 * nail)
    ax = THUMB[3] - THUMB[2]; ln = np.linalg.norm(ax); ax = ax / ln; v = (P - THUMB[2]) @ ax; dor = np.array([0.75, -0.45, 0.55]); dor -= ax * (dor @ ax); dor /= np.linalg.norm(dor); sd = np.cross(ax, dor); q = P - THUMB[2] - v[:, None] * ax; t = (x > 0.0685) & (y > 0.080); bk = sstep(0.0, 0.55, N @ dor); k = np.exp(-(v / 0.0080) ** 2); e = np.abs(q @ sd)
    nl = t * sstep(0.0100, 0.0118, v) * sstep(ln - 0.0008, ln - 0.0022, v) * sstep(0.30, 0.55, N @ dor) * sstep(0.0128, 0.0114, e); d += t * k * bk * 0.0013 * (0.8 * soft.soft_folds(v * 200 + 1.5 * w, 1.6) + 0.6); d = d * (1 - nl) - 0.0010 * nl + 0.0006 * t * bk * np.exp(-((v - 0.0092) / 0.0014) ** 2) * (e < 0.0125); red = np.where(t, np.maximum(0.6 * k * bk, 0.5 * sstep(0.010, 0.028, v)) * (1 - 0.7 * nl), red)
    hb = back * sstep(0.112, 0.095, y); r = np.clip(y / 0.105, 0, 1)
    for xt in FX:
        d += hb * 0.0015 * np.exp(-((x - xt * (0.35 + 0.65 * r)) / 0.0034) ** 2)
    d += hb * 0.0011 * np.exp(-((x + 0.004 + 0.35 * (y - 0.050) + 0.0045 * np.sin(y * 150)) / 0.0018) ** 2); return d, np.clip(red, 0, 1)


def carve_strap(P, N):
    k = Leather(P, 231, 0.6); a = np.arctan2(P[:, 0], P[:, 2]); k.stitch(P[:, 1] + 0.0080, a * 0.056, 1, 0.0056, 0.0009); k.stitch(P[:, 1] + 0.0262, a * 0.060, 1, 0.0056, 0.0009); k.d -= 0.0018 * np.exp(-((a + 0.62) * 0.058 / 0.0013) ** 2); return k.d, k.a


def carve_upper(P, N):
    x, y, z = P.T; k = Leather(P, 241, 1.3); ax = np.abs(x)
    c = z - (0.176 - 4.0 * x * x); k.step(c, 0.0015); k.stitch(c - 0.0056, x * 1.15 + y * 0.5, gap=0.0040)                                            # 鞋头：一块厚皮盖过来，弧形的边，双线
    k.fold(z + 1.8 * x * x, 52, 0.0040, np.exp(-((z - 0.130) / 0.019) ** 2) * sstep(0.050, 0.085, y))                                                   # 前掌走路折出来的横褶
    k.fold(y + 0.30 * z, 40, 0.0044, np.exp(-((y - 0.145 + 0.25 * z) / 0.030) ** 2) * sstep(0.030, 0.044, ax)); k.fold(y - 0.15 * z, 30, 0.0022, np.exp(-((y - 0.235) / 0.035) ** 2) * sstep(0.032, 0.046, ax))      # 踝上的褶
    # 鞋舌两边的鞋眼片：从脚背一直到筒口，中间陷下去露出鞋舌
    front = sstep(0.034, 0.048, z - 0.075 * np.clip(y - 0.2, 0, 0.2)) * sstep(0.128, 0.122, z); w = 0.0130 + 0.022 * np.clip(y - 0.10, 0, 0.25); g = ax - w; o = w + 0.0185 - ax; k.d -= front * 0.0030 * sstep(0.0010, -0.0010, g); s = y - z
    k.step(o, 0.0010, front * (g > 0)); k.stitch(g - 0.0032, s, front); k.stitch(o - 0.0032, s, front); k.fold(y, 38, 0.0022, front * (g < -0.001))
    # 后帮和侧面的拼缝：从鞋眼片底下弯到鞋跟；鞋跟一条竖皮
    q = 0.080 + 0.030 * sstep(0.10, -0.02, z) + 0.008 * np.sin(z * 24) - y; sd = sstep(0.3, 0.7, np.abs(N[:, 0])) * sstep(0.115, 0.105, z); k.step(q, 0.0012, sd); k.stitch(q - 0.0050, z, sd, gap=0.0040)
    heel = sstep(0.5, 0.85, -N[:, 2]) * (y > 0.03); k.step(0.0155 - ax, 0.0012, heel); k.stitch(0.0122 - ax, y, heel)
    k.d += 0.0026 * np.sin(np.pi * np.clip((y - 0.318) / 0.030, 0, 1)); k.stitch(y - 0.314, np.arctan2(x, z - 0.02) * 0.077); k.d -= 0.0014 * np.exp(-((y - 0.0355) / 0.0024) ** 2); return k.d, k.a


def carve_welt(P, N):
    """沿条朝上那面一圈粗针脚，沿着边走。"""
    k = Leather(P, 261, 0.4); a = np.arctan2(P[:, 2] - 0.09, P[:, 0] * 2.4); s = a * 0.115; u = np.abs((s / 0.0090) % 1.0 - 0.5) * 2; k.d += sstep(0.5, 0.8, N[:, 1]) * (0.0010 * sstep(0.80, 0.55, u) - 0.0004); return k.d, k.a + 0.6


def carve_sole(P, N):
    side = 1 - np.abs(N[:, 1]); return 0.0005 * fbm(P * 60, 2, 271) - side * 0.0013 * np.exp(-((P[:, 1] - 0.0180) / 0.0013) ** 2) - 0.0014 * np.clip(fbm(P * 26, 2, 272) - 0.28, 0, 1) * side, np.zeros(len(P))


def carve_belt(P, N):
    k = Leather(P, 281); y = np.abs(P[:, 1]); s = np.arctan2(P[:, 0] / WAIST[0], P[:, 2] / WAIST[1]) * 0.20; out = sstep(0.2, 0.6, (N * P * [1, 0, 1]).sum(1) / 0.17); k.stitch(y - 0.0292, s, out, 0.0078, 0.0012); k.d -= out * 0.0009 * np.exp(-((y - 0.0252) / 0.0011) ** 2); return k.d, k.a


def carve_tail(P, N):
    x, y = P[:, 0], P[:, 1]; out = sstep(0.2, 0.6, N[:, 2]); k = Leather(P, 291); u = ((x + 0.062) / 0.0235 + 0.5) % 1.0 - 0.5; hole = np.where((x < -0.050) & (x > -0.118), np.hypot(u * 0.0235, y), 1); k.d += out * (-0.0028 * sstep(0.0042, 0.0030, hole) + 0.0007 * np.exp(-((hole - 0.0052) / 0.0012) ** 2)); k.stitch(np.abs(y) - 0.0262, x, out * (x > -0.108), 0.0078, 0.0012); return k.d, k.a


def carve_bag(w, h, seed, lid=0.0):
    """lid 是盖子中心高多少；0 是包身。盖子中间再压一条舌头，铜扣钉在它上面。"""
    def fn(P, N):
        x, y = P[:, 0], P[:, 1]; f = sstep(0.4, 0.8, N[:, 2]); k = Leather(P, seed, 1.5); lo = lid - h / 2; sx, sy = w / 2 - np.abs(x), y - lo; e = np.minimum(sx, sy); k.stitch(e - 0.0090, np.where(sx < sy, y, x), f * (y < (0.06 if lid else 0.03)), 0.0076, 0.0012)
        if lid:
            k.step(0.0052 - e, 0.0010, f); t = np.maximum(np.abs(x) - 0.0150, -(y + 0.050)); k.step(-t, 0.0012, f); k.stitch(t + 0.0034, y + x, f, 0.0066, 0.0010)
        return k.d, k.a
    return fn


def plain(seed, amp):
    def fn(P, N):
        k = Leather(P, seed, amp); return k.d, k.a + 0.3
    return fn


CARVE = {"glove": (0.0011, carve_glove), "hand_skin": (0.0010, carve_skin), "glove_strap": (0.0016, carve_strap), "boot_upper": (0.0015, carve_upper), "boot_welt": (0.0024, carve_welt), "boot_sole": (0.0040, carve_sole), "belt": (0.0021, carve_belt), "belt_tail": (0.0014, carve_tail), "belt_keeper": (0.0020, plain(301, 0.5)), "hook_hanger": (0.0020, plain(302, 0.7)),
         "pouch_big": (0.0017, carve_bag(0.108, 0.134, 311)), "flap_big": (0.0016, carve_bag(0.116, 0.078, 321, 0.032)), "pouch_slim": (0.0017, carve_bag(0.084, 0.124, 331)), "flap_slim": (0.0016, carve_bag(0.092, 0.070, 341, 0.031))}


def tuck(V):
    """藏在指套里的那段手指收细一点，减过面的低模才不会从皮套里冒出来。"""
    V = V.copy(); i = finger_of(V[:, 0]); k = 0.14 * sstep(-0.0005, -0.0030, V[:, 1] - OPEN[i]) * (V[:, 1] > 0.108) * (V[:, 0] < 0.0685); V[:, 0] += k * (FX[i] - V[:, 0]); V[:, 2] *= 1 - k
    ax = (THUMB[2] - THUMB[1]) / np.linalg.norm(THUMB[2] - THUMB[1]); q = V - T_END; e = q @ ax; k = 0.12 * sstep(-0.0005, -0.0030, e) * sstep(-0.030, -0.020, e) * (V[:, 0] > 0.062) * (V[:, 1] > 0.066) * (V[:, 2] < -0.008); V = V - k[:, None] * (q - e[:, None] * ax)
    r = np.hypot(V[:, 0] / 0.0275, (V[:, 1] - 0.050) / 0.0265); V[:, 2] -= 0.0022 * sstep(0.78, 1.02, r) * (V[:, 2] > 0.012) * (V[:, 1] < 0.100); return V      # 手背洞口边上的皮低一点，不顶出来


def press(V, gap=0.0004):
    """握满时会插进握把的皮，推到握把表面，再反算回静止形状。握姿改了跟着变。"""
    H = hand_at("l"); P = apply(H, V); B = rig.bones(); rest = {b.name: b.M for b in B}; loc = rig.pose(rig.gripped("l")); W = {}
    for b in B:
        W[b.name] = (W[b.parent] if b.parent else np.eye(4)) @ loc.get(b.name, np.linalg.inv(rest[b.parent]) @ b.M if b.parent else b.M)
    names, w = hand_skin("l")(P)
    for _ in range(3):
        Q, A = soft.deform(P, names, w, W, rest); q = apply(np.linalg.inv(W["arm_l_hand"]), Q); d = q[:, 1:] - rig.GRIP[1:]; r = np.linalg.norm(d, axis=1); k = np.maximum(rig.GRIP_R + gap - r, 0) * sstep(0.080, 0.070, np.abs(q[:, 0])); m = k > 0
        if not m.any():
            break
        u = np.zeros((m.sum(), 3)); u[:, 1:] = d[m] / np.maximum(r[m], 1e-6)[:, None] * k[m][:, None]; u = u @ W["arm_l_hand"][:3, :3].T; P[m] += np.linalg.solve(A[m], u[:, :, None])[:, :, 0]
    return apply(np.linalg.inv(H), P)


def refine(V, F, uv):
    """虎口和拇指根加密到 12 毫米左右，弯起来不打折；别处不动。同一条边两侧一起切，不会裂。"""
    s = 1 / (0.012 + 0.030 * sstep(0.034, 0.060, np.linalg.norm((V - [0.052, 0.050, -0.020]) * [1, 0.85, 1], axis=1))); Q = np.concatenate([V * 1e-6, uv * 1e-6, (V - [0.052, 0.050, -0.020]) * s[:, None]], 1); Q, F, _ = soft.densify(Q, F, np.zeros(len(F), np.int8), 1.0); return Q[:, :3] * 1e6, F, Q[:, 3:5] * 1e6


def carve(parts):
    """给身体的 prepare 调：就地雕高模。每件的结果存在 .cache/barto_gear/carved，网格和雕法没变就直接读。"""
    local = lambda fn, L: lambda V: apply(np.linalg.inv(L), fn(apply(L, V)))
    f, i, prims, L = parts["hand_skin"]["lo"]; parts["hand_skin"]["lo"] = (f, i, [(m, local(tuck, L)(V), F, uv) for m, V, F, uv in prims], L); f, i, prims, L = parts["glove"]["lo"]; out = []
    for m, V, F, uv in prims:
        V, F, uv = refine(apply(L, V), F, uv); out.append((m, apply(np.linalg.inv(L), press(V)), F, uv))
    parts["glove"]["lo"] = (f, i, out, L); f, i, prims, L = parts["glove"]["hi"]; parts["glove"]["hi"] = (f, i, [(m, local(press, L)(V), F, uv) for m, V, F, uv in prims], L)
    out = ROOT / ".cache" / "barto_gear" / "carved"; out.mkdir(parents=True, exist_ok=True); shared = inspect.getsource(Leather) + repr((rig.FINGER, rig.THUMB, OPEN.tolist(), T_END.tolist(), CUFF, WAIST, sorted((n, np.round(m, 4).tolist()) for n, m in rig.gripped("l").items())))
    for n, (h, fn) in CARVE.items():
        f, i, prims, L = parts[n]["hi"]; key = hashlib.md5((shared + inspect.getsource(fn) + repr([c.cell_contents for c in fn.__closure__ or ()]) + repr(h)).encode() + b"".join(p[1].tobytes() + p[2].tobytes() for p in prims)).hexdigest(); c = out / f"{n}.pkl"; old = pickle.loads(c.read_bytes()) if c.exists() else (None, None)
        if old[0] != key:
            t = time.time(); old = (key, soft.sculpt(prims, h, fn)); c.write_bytes(pickle.dumps(old)); print(f"    雕 {n}：{sum(len(p[2]) for p in old[1])} 三角，{time.time() - t:.1f} 秒", flush=True)
        parts[n]["hi"] = (f, i, old[1], L)
