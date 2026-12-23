"""湿檐旧王：部件摆放、骨骼、蒙皮、高模雕刻。单位米，+Y 上，+Z 前，左侧是 +X。尺寸依据 DESIGN.md 1.4-8 和 concept/09.jpg。"""
import numpy as np
from scipy.spatial import cKDTree

from assets import _soft as soft
from assets._soft import Chain, fbm, folds, ridge, sstep, worley
from pipeline.assemble import Asset, Bone, Place
from pipeline.xf import R, S, T, apply, bone_frame

HEAD_Y = 4.4                    # 八条腕根的圆心离地
HEAD = T(0, HEAD_Y, 0)
SIDES = {"l": 1, "r": -1}
# 名字 -> (方位角，从正前量起；根的高度、离中轴多远；往下斜多少度；长；粗细；节数；梢上没有甲的一段)。1、2 是攻击腕，2 在最前；3、4 是支撑腕，往上抓
ARMS = {1: (72, -0.36, 0.92, 24, 7.8, 0.96, 16, 1.2), 2: (42, -0.90, 0.88, 32, 7.8, 0.82, 16, 1.2), 3: (112, -0.12, 0.95, -6, 9.4, 0.92, 14, 0.35), 4: (152, -0.20, 0.88, -10, 8.4, 0.88, 14, 0.35)}
THICK = {"l": 1.03, "r": 0.97}  # 左右粗细略有差别
RATIO = 2.85                    # 根节比梢节长几倍
# 眼：(x, y, z, 半径, 朝外偏多少度, 朝上偏多少度)，左半边；头局部坐标
EYES = [(0.60, -0.24, 1.60, 0.265, 12, -4), (0.99, 0.16, 1.44, 0.170, 30, 8), (1.08, -0.42, 1.36, 0.150, 34, -14), (0.40, 0.25, 2.03, 0.108, 6, 2), (1.44, -0.10, 1.13, 0.115, 52, -2), (1.46, 0.16, 0.78, 0.085, 70, 10)]
# 头冠五层：哪几层跟哪根骨头，层的铰链高度。下层压上层，铰链在下沿，张开时上沿往外倒
TIERS = {1: "crown", 2: "crown", 3: "mid", 4: "low", 5: "rim"}
HINGE = {"mid": 1.46, "low": 0.84, "rim": 0.40}


def crown_r(z):
    z = np.asarray(z, float); t = np.abs(z - 1.66) / np.where(z > 1.66, 2.0, 2.045) * (1 + 0.16 * np.maximum(0, 1.66 - z)); return 1.56 * np.maximum(0.0004, 1 - t ** np.where(z > 1.66, 2.4, 1.95)) ** np.where(z > 1.66, 0.9, 0.5)


# ===== 触腕 =====
ARM_L = 7.8                     # Sculta 里画的长度；支撑腕缩到 7.0
PLATES = "abcdef"


def arm_r(t):
    """腕的半宽，t 从根 0 到梢 1。和 _arm.sculta 的 armr 同一条式子。"""
    t = np.asarray(t, float)
    return (0.058 + 0.287 * np.maximum(0, 1 - t) ** 0.62) * np.clip((1.004 - t) / 0.045, 1e-4, 1) ** 0.52


def march(t0, t1, k):
    """从 t0 走到 t1，每步是当地半宽的 k 倍（k 也可以是 t 的函数）。返回各步的 (t, 步长 米)。"""
    out, s = [], t0 * ARM_L
    while s < t1 * ARM_L:
        d = float((k(s / ARM_L) if callable(k) else k) * arm_r(s / ARM_L)); out.append((s / ARM_L, d)); s += d
    return out


def belly(t, a):
    """腹面上的一点和法线（腕局部，未缩放）。a 是截面角，90 度是腹面正中。"""
    r = float(arm_r(t)) * 0.965; p = lambda q: np.array([0.90 * np.cos(q) * (1 + 0.10 * max(0, np.sin(q))), 0, -(0.86 * np.sin(q) - 0.13 * max(0, np.sin(q)) ** 3)]) * r
    q = np.radians(a); d = p(q + 1e-3) - p(q - 1e-3); n = np.cross([0, 1.0, 0], d); n /= np.linalg.norm(n)
    return p(q) + [0, t * ARM_L, 0], n if n @ p(q) > 0 else -n


# 每片甲：(根部位置 t, 节距)；每只吸盘：(t, 左右, 半径)。梢上 1.2 米攻击腕没有甲
PLATE_AT = march(0.012, 0.965, lambda t: 2.60 - 1.05 * sstep(0.45, 0.85, t))
SUCK_AT = [(t + (0.5 * d / ARM_L if x > 0 else 0), x, 0.49 * float(arm_r(t))) for x in (-1, 1) for t, d in march(0.050, 0.955, 1.10)]


CUT = 3                         # 支撑腕断在第几节后面，和动画总表的 limbs.cut 一致
CUT_T = float((1 - RATIO ** (-CUT / 13)) / (1 - RATIO ** (-14 / 13)))      # 断口在腕长的几成；_arm.sculta 的 cutz 是它乘 7.8


def cut_skin(ch, side, at=None):
    """断口两边各跟各的骨头：near 只认前三节，far 只认第四节往后。断开时引擎只分骨头，网格不会被拉长。"""
    def fn(P):
        W = ch.weights(ch.along(P) if at is None else np.full(len(P), at)); k = CUT + 1
        if side == "near":
            W[:, k - 1] += W[:, k:].sum(1); W[:, k:] = 0
        else:
            W[:, k] += W[:, :k].sum(1); W[:, :k] = 0
        return [ch.parent, *ch.bones], W
    return fn


def arm_places(ch, wide, bare, group):
    """一条腕的全部摆放。ch 是链，wide 是粗细倍率，bare 是梢上没有甲的长度（米）。"""
    ky = ch.len / ARM_L; out = [(f"arm_core_{q}", ch.M @ S(wide, ky, wide), None, 0) for q in ("near", "far")]; cut = ch.n == 14
    if cut:
        out += [(f"stump_{q}", ch.M @ T(0, CUT_T * ch.len, 0) @ S(wide * float(arm_r(CUT_T))), None, 0) for q in ("near", "far")]
    for i, (t, d) in enumerate(PLATE_AT):
        if t * ch.len > ch.len - bare:
            break
        r = float(arm_r(t)); q = 1.0 if i % 2 else 1.025
        out.append((f"arm_plate_{PLATES[(i * 5 + i // 6) % 6]}", ch.M @ T(0, t * ch.len, 0) @ S(wide * r * q, d * ky, wide * r * q), t * ch.len + 0.45 * d * ky, 0))
    for i, (t, x, r) in enumerate(SUCK_AT):
        if cut and abs(t - CUT_T) * ch.len < 0.30 * r * wide / 0.49:      # 正跨在断口上的不要
            continue
        p, n = belly(t, 90 - x * 33); m = bone_frame([0, 0, 0], n, [0, 1, 0]); m[:3, 3] = p * [wide, ky, wide]
        out.append(("arm_sucker", ch.M @ m @ S(r * wide), t * ch.len, i % 2))
    return out


def arm_chain(side, k):
    az, y, r, down, length, wide, n, bare = ARMS[k]; a = np.radians(az); x = SIDES[side]; d = np.array([x * np.sin(a), 0, np.cos(a)]); o = d * r + [0, y, 0]; f = d * np.cos(np.radians(down)) - [0, np.sin(np.radians(down)), 0]
    return Chain(f"arm_{side}{k}", HEAD @ bone_frame(o, o + f, [0, 1, 0]), length, n, RATIO, "head")


def build():
    """骨骼和摆放。返回 (bones, places, chains)。"""
    bones, pl, chains = [], [], {}; B = lambda n, p, M: bones.append(Bone(n, p, np.asarray(M, float)))

    def put(part, M, bone, group="head", atlas="head", skin=None, tex=1.0, **k):
        q = Place(part, M, bone, group=group, atlas=atlas, skin=skin, tex=tex * float(np.cbrt(abs(np.linalg.det(M[:3, :3])))), **k); pl.append(q); return q      # 贴图精度按摆好以后的真实大小算
    B("root", None, np.eye(4)); B("body", "root", HEAD); B("head", "body", HEAD); B("crown", "head", HEAD)
    # ----- 头冠 -----
    for i in range(6):                       # 六瓣，每瓣两片甲；三圈能各自张开
        up = "head"
        for g, z in HINGE.items():
            a = 60 * i + 30; r = float(crown_r(z)); n = f"crown_{g}_{i + 1}"; B(n, "crown", HEAD @ R("y", a) @ T(0, z, r))
    for k, g in TIERS.items():
        for i in range(12):
            if k == 4 and i in (5, 6) or k == 5 and i in (0, 11, 5, 6) or k == 5 and i in (1, 2, 9, 10):      # 正前面让给额甲，正后面让给墨囊
                continue
            n = "crown" if g == "crown" else f"crown_{g}_{i // 2 + 1}"; put(f"panel_{k}", HEAD @ R("y", 30 * i + 15), n, "crown", "crown", variant=int(k >= 4 and i in (0, 1, 10, 11)))
        for i in range(12):
            if k == 4 and i in (0, 6) or k == 5 and i in (0, 1, 11, 6) or k == 5 and i in (2, 3, 9, 10):
                continue
            n = "crown" if g == "crown" else f"crown_{g}_{i // 2 + 1}"; put(f"rib_{k}", HEAD @ R("y", 30 * i), n, "crown", "crown", variant=int(k >= 4 and i in (0, 1, 11)))
    put("crown_core", HEAD, "head", "crown", "crown", tex=0.12); put("crown_tip", HEAD, "crown", "crown", "crown")
    # ----- 额甲、神经结 -----
    for n, x, z, r in (("brow_m", 0.0, 1.98, 0.18), ("brow_l", 0.95, 1.40, 0.14), ("brow_r", -0.95, 1.40, 0.14)):
        B(n, "head", HEAD @ T(x, z, np.sqrt((float(crown_r(z)) + r) ** 2 - x * x)))
    put("brow_mid", HEAD, "brow_m", "crown", "crown", tex=1.3)
    for s, x in SIDES.items():
        put("brow_side", HEAD @ S(x, 1, 1), f"brow_{s}", "crown", "crown", tex=1.3, variant=x)
    m = HEAD @ T(0, 0.88, 1.50) @ R("x", -4); B("nerve", "head", m); put("nerve", m, "nerve", "crown", "head", tex=0.2)
    # ----- 脸 -----
    put("head", HEAD, "head", tex=1.0)
    for s, x in SIDES.items():
        for i, (ex, ey, ez, r, out, upd) in enumerate(EYES):
            r = r * (1.12 if i < 3 else 1.06)
            m = HEAD @ T(x * ex, ey, ez) @ R("y", x * out) @ R("x", -upd); n = f"eye_{s}{i + 1}"; B(n, "head", m); put("eye_ball", m @ S(r), n, "eyes", tex=0.8, uv_r=0.90 * r, variant=i)
            for w, a in (("up", -9 if i in (0, 1) else -22), ("low", 34)):
                n = f"eye_{s}{i + 1}_lid_{w}"; B(n, "head", m); put(f"lid_{w}", m @ R("z", x * (17 if i < 2 else 10)) @ R("x", a) @ S(r), n, "eyes", tex=1.0, variant=min(i, 2))
    # ----- 口器 -----
    mouth = HEAD @ T(0, -1.03, 1.97) @ R("x", 94); put("lip", mouth, "head", tex=1.3); put("throat", mouth @ T(0, -0.10, 0) @ S(0.80), "head", atlas="arm", tex=0.5)
    for i in range(8):
        B(f"jaw_{i + 1}", "head", mouth @ R("y", 180 - 45 * i) @ T(0, -0.02, 0.30))
    for row, (cnt, rad, y, L_, w, lean) in enumerate(((16, 0.305, -0.005, 0.185, 0.19, -64), (12, 0.265, -0.11, 0.14, 0.16, -72))):
        for i in range(cnt):
            a = 360 * (i + 0.5 * row) / cnt; q = 1 + 0.22 * np.sin(i * 2.7 + row); put("tooth", mouth @ R("y", a) @ T(0, y, rad) @ R("x", lean + 5 * np.sin(i * 1.9)) @ S(w * q, L_ * q, w * q), f"jaw_{int(4 - round(a / 45)) % 8 + 1}", "teeth", tex=1.2, variant=i % 2)
    # 口须四条
    for s, x in SIDES.items():
        for k, (fx, fy, fz, out) in enumerate(((0.27, -0.80, 1.66, 0.60), (0.33, -1.08, 1.58, 0.95))):
            d = np.array([x * out, -0.50, 0.62 if k == 0 else 0.35]); ch = Chain(f"feeler_{s}{k + 1}", HEAD @ bone_frame([x * fx, fy, fz], [x * fx, fy, fz] + d, [0, 0, 1]), 1.75 - 0.15 * k, 6, 1.6, "head"); chains[ch.name] = ch
            put("feeler", ch.M @ S(1.10 - 0.14 * k, ch.len / 1.6, 1.10 - 0.14 * k), ch.bones[0], ch.name, skin=ch.skin())
    # ----- 墨囊、喷管 -----
    m = HEAD @ T(0, 0.60, -1.68) @ R("x", -94); B("sac", "head", m); put("ink_sac", m @ S(1.08), "sac", "sac", "arm", tex=0.7)
    m = HEAD @ T(0, -1.36, 1.50) @ R("x", 150); B("funnel_01", "head", m); put("funnel_1", m @ S(0.92), "funnel_01", atlas="arm"); m = m @ T(0, 0.22, 0); B("funnel_02", "funnel_01", m); put("funnel_2", m @ S(0.92), "funnel_02", atlas="arm"); B("funnel_tip", "funnel_02", m @ T(0, 0.27, 0))
    # ----- 八条腕 -----
    for s in SIDES:
        for k, spec in ARMS.items():
            ch = arm_chain(s, k); chains[ch.name] = ch
            for part, X, at, var in arm_places(ch, spec[5] * THICK[s], spec[7], ch.name):
                b = ch.bones[0] if at is None else ch.bones[min(ch.n - 1, max(0, int(np.searchsorted(ch.at, at, "right")) - 1))]; side = part[-4:].strip("_") if part[:5] in ("arm_c", "stump") else "near" if at < CUT_T * ch.len else "far"
                put(part, X, b, ch.name + "_cut" if part[:5] == "stump" else ch.name, "arm", skin=cut_skin(ch, side, at) if k > 2 else ch.skin(at), variant=var, lod_max=1 if part == "arm_sucker" else 9)
    for ch in chains.values():
        up = "head"
        for n, m in zip(ch.bones, ch.frames()):
            B(n, up, m); up = n
        B(f"{ch.name}_tip", up, ch.M @ T(0, ch.len, 0))
    return bones, pl, chains


# ===== 高模雕刻 =====
def sculpt_core(P, N):
    """肉芯：横褶、皮下的肌束、鼓起的筋、吸盘根部顶起来的一圈肉。"""
    s, r = P[:, 1], arm_r(P[:, 1] / ARM_L); k = 1 / np.maximum(r, 0.03); ang = np.degrees(np.arctan2(-P[:, 2], P[:, 0])); vent = sstep(20, 60, ang) * sstep(160, 120, ang)       # 1 是腹面
    side = 1 - vent; warp = 0.35 * fbm(P * [5, 5, 5], 3, 1)
    phase = np.interp(s, *RINGS)            # 褶的疏密跟着粗细走
    ring = folds(phase + warp + 0.12 * np.sin(np.radians(3 * ang)), 0.45) * (0.45 + 0.55 * sstep(-0.3, 0.4, fbm(P * [6, 3, 6], 2, 2)))
    fine = folds(phase * 3.1 + 1.6 * warp, 0.35)
    d = 0.050 * r * ring * (0.35 + 0.65 * side) + 0.012 * r * fine * side + 0.035 * r * fbm(P * [7, 2.4, 7], 3, 3) + 0.010 * r * fbm(P * 30, 3, 4)
    vein = ridge(fbm(P * np.array([5.5, 1.5, 5.5]) + 0.35 * fbm(P * 9, 2, 5)[:, None], 2, 6), 0.055) * sstep(-0.25, 0.25, fbm(P * 1.7, 2, 7)) * side
    d += 0.030 * r * vein
    c = np.array([belly(t, 90 - x * 33)[0] for t, x, _ in SUCK_AT]); rad = np.array([q for *_, q in SUCK_AT]); dd, ii = cKDTree(c).query(P, k=4); q = (dd / rad[ii]); near = q.min(1)
    d += (0.20 * np.exp(-((near - 1.02) / 0.26) ** 2) - 0.10 * np.exp(-((near - 1.42) / 0.14) ** 2)) * 0.49 * r * sstep(0.2, 0.6, vent)                      # 吸盘根上一圈肉，外面一道沟
    d -= 0.05 * r * np.exp(-((ang - 90) / 7) ** 2) * vent * sstep(0.9, 1.2, near)
    tint = 0.18 + 0.20 * fbm(P * [4, 1.5, 4], 3, 8) + 0.30 * vein + 0.35 * np.exp(-((near - 1.0) / 0.3) ** 2) * vent + 0.10 * (1 + ring)
    return d, tint


_t = np.linspace(0, 1, 800)
RINGS = (_t * ARM_L, np.concatenate([[0], np.cumsum(np.diff(_t) * ARM_L / (0.30 * np.maximum(arm_r(_t[1:]), 0.03)))]))


def sculpt_plate(seed):
    def fn(P, N):
        """甲片（单位尺寸）：顺着腕的指甲纹、几道浅生长坎、磕缺的外沿、每侧一颗铆钉。大面要干净，才像壳不像皮。"""
        u = np.arctan2(P[:, 0], P[:, 2]) / 1.73; v = (P[:, 1] + 0.18) / 1.36; o = P + seed * 11.3; c = np.stack([P[:, 0], P[:, 2]], 1); out = sstep(-0.1, 0.3, (N[:, [0, 2]] * c).sum(1) / np.linalg.norm(c, axis=1)); z = np.full(len(P), seed * 3.0 + 0.37)
        warp = fbm(o * 1.8, 3, 11); grain = fbm(np.stack([u * 17 + 1.0 * warp, v * 1.1, z], 1), 3, 12); step = (v * 2.2 + 0.4 * warp + 0.2 * u * u) % 1.0; grow = sstep(0.0, 0.85, step) * sstep(1.0, 0.92, step) * sstep(0.0, 0.35, fbm(o * 1.1, 2, 20))
        crack = ridge(fbm(np.stack([u * 4.6 + 0.6 * warp, v * 0.9, z], 1), 2, 14), 0.045) * sstep(0.15, 0.35, fbm(o * 1.3, 2, 15)) * sstep(0.45, 0.95, v); nick = np.clip(fbm(np.stack([u * 3.6, z, z], 1), 3, 17) * 1.7 - 0.2, 0, 1) * sstep(0.72, 1.0, v) ** 2
        far = sstep(0.80, 0.90, v) * sstep(1.02, 0.97, v); side = sstep(0.80, 0.93, np.abs(u)); rim = np.maximum(sstep(0.86, 0.93, v), side); riv = np.hypot((P[:, 1] - 0.80) / 0.050, (np.abs(u) - 0.79) * 1.75 / 0.125); on = sstep(1.0, 0.7, riv)
        d = out * ((0.016 * grain + 0.018 * grow + 0.035 * fbm(o * 1.7, 3, 18) - 0.040 * crack) * (1 - 0.6 * rim) * (1 - on) + 0.030 * far - 0.022 * np.exp(-((v - 0.80) / 0.022) ** 2) - 0.020 * np.exp(-((riv - 1.25) / 0.2) ** 2)); D = N * d[:, None]; D[:, 1] -= 0.09 * nick
        return D, np.clip(0.10 + 0.13 * grain + rim * (0.30 + 0.5 * warp) + 0.25 * on - 0.4 * crack, 0, 1) * (0.3 + 0.7 * out)
    return fn


def sculpt_stump(P, N):
    """断面（按半宽 1 画，断口在 y=0）：外圈翻卷的皮，往里一束束肌肉，正中一根神经索。圆鼓的侧面还是皮。"""
    r, a = np.hypot(P[:, 0], P[:, 2]), np.arctan2(P[:, 0], P[:, 2]); w = fbm(P * 3.0, 3, 24); face = sstep(0.55, 0.85, np.abs(N[:, 1])); R0 = np.where(P[:, 1] > 0, 0.60, 0.88); q = r / R0 + 0.05 * w
    b = worley(np.stack([np.cos(a) * r * 5.5, P[:, 1] * 0.2, np.sin(a) * r * 5.5], 1), 25); bundle = sstep(0.02, 0.30, b[:, 1]) * sstep(0.26, 0.36, q) * sstep(0.95, 0.85, q); cord = sstep(0.24, 0.17, q); moat = np.exp(-((q - 0.27) / 0.045) ** 2); lip = np.exp(-((q - 0.98) / 0.07) ** 2)
    d = face * (0.045 * bundle + 0.06 * cord - 0.06 * moat + 0.05 * lip + 0.02 * w - 0.03) + (1 - face) * (0.030 * folds(P[:, 1] * 6 + 0.9 * w, 0.4) + 0.03 * w); return d, 0.35 + face * (0.35 + 0.25 * bundle - 0.5 * cord - 0.25 * moat) + 0.15 * w


def sculpt_sucker(P, N):
    """吸盘（单位尺寸）：碗壁的放射褶，唇上几道小豁，边沿不圆，颈上一圈圈勒痕。"""
    a, r, y = np.arctan2(P[:, 0], P[:, 2]), np.hypot(P[:, 0], P[:, 2]), P[:, 1]; w = fbm(np.stack([np.cos(a) * 1.5, np.sin(a) * 1.5, y * 1.5], 1), 2, 21)
    bowl = sstep(0.30, 0.45, r) * sstep(0.86, 0.70, r) * sstep(0.2, 0.35, y); lip = sstep(0.70, 0.88, r) * sstep(0.30, 0.5, y)
    d = 0.050 * folds(a * 24 / (2 * np.pi) + 1.2 * w, 0.2) * bowl + 0.030 * folds(a * 11 / (2 * np.pi) + 1.8 * w, 0.72) * lip + 0.060 * w + 0.010 * fbm(P * 7, 2, 23) + 0.040 * folds(y * 5 + 0.7 * w, 0.4) * sstep(0.30, 0.1, y)
    return d, 0.30 + 0.45 * lip + 0.20 * bowl - 0.6 * sstep(0.36, 0.2, r) * sstep(-0.1, 0.1, y) + 0.10 * w


SNOUT = np.array([0, -1.05, 1.95])     # 吻心，头局部
MUZZLE_RED = lambda P: sstep(1.0, 0.25, np.linalg.norm((P - SNOUT) * [1, 1, 0.8], axis=1))


def arm_roots():
    """四条左侧腕的根：(圆心, 方向)，头局部。"""
    for k in ARMS:
        ch = arm_chain("l", k); yield ch.M[:3, 3] - [0, HEAD_Y, 0], ch.M[:3, 1]


def sculpt_head(P, N):
    """头皮：油亮的厚革，平滑，只有几道大褶：眼周一两圈，眉心竖褶，鼻梁和吻上横褶，腮下松垂的肉，腕根一圈红肉领。毛孔交给引擎的近景细节。标记是发红。"""
    x = np.abs(P[:, 0]); w = fbm(P * 1.6 + 0.4, 2, 31); w2 = fbm(P * 4.5, 2, 32); front = sstep(0.2, 1.1, P[:, 2]); d = 0.026 * w + 0.007 * w2; q = np.full(len(P), 9.0); red = np.zeros(len(P)); amp = np.zeros(len(P)); A = P * [1, 1, 1]; A[:, 0] = x
    for ex, ey, ez, r, *_ in EYES:                       # 每个点只听离它最近的那只眼的，褶才不会打架
        e = np.linalg.norm(A - np.array([ex, ey, ez]), axis=1) / r; m = e < q; q[m] = e[m]; amp[m] = r; red = np.maximum(red, sstep(1.70, 1.05, e))
    d += amp * 0.13 * folds(q * 1.05 + 0.35 * w + 0.20, 0.10) * np.exp(-((q - 1.75) / 0.45) ** 2)
    far = sstep(1.5, 2.3, q); mz = MUZZLE_RED(P) * front; ax = P[:, 1] * 0.8 - P[:, 2] * 0.35; nose = sstep(0.42, 0.16, x) * front * sstep(-1.6, -0.9, P[:, 1]) * sstep(0.0, -0.35, P[:, 1])
    cross = np.maximum(nose, 0.6 * mz) * sstep(1.2, 1.7, q); d += 0.016 * folds(ax * 5.0 + 0.45 * w + 1.8 * x * x, 0.15) * cross
    brow = np.exp(-(x / 0.16) ** 2) * front * sstep(-0.12, 0.10, P[:, 1]); d += 0.030 * folds(P[:, 0] * 5.2 + 0.25 * w, 0.2) * brow
    low = sstep(-0.35, -1.0, P[:, 1]) * (1 - mz); az = np.arctan2(P[:, 0], P[:, 2]); d += 0.026 * folds(P[:, 1] * 2.6 + 0.6 * w + 0.25 * np.sin(2.3 * az), 0.15) * low
    for o, f in arm_roots():                             # 腕根：外翻的一圈肉领，领外一道深沟
        v = A - o; t = v @ f; rad = np.linalg.norm(v - t[:, None] * f, axis=1); near = sstep(-0.05, 0.12, t) * sstep(0.62, 0.45, t); d += near * (0.030 * np.exp(-((t - 0.36) / 0.07) ** 2) - 0.030 * np.exp(-((t - 0.22) / 0.05) ** 2)) * sstep(0.62, 0.50, rad); red = np.maximum(red, 0.55 * sstep(0.27, 0.36, t) * sstep(0.56, 0.48, rad))
    lea = soft.soft_folds(2.1 * fbm(P * [1.3, 3.0, 1.3] + 0.25 * w[:, None], 2, 35), 1.6); d += 0.015 * lea * sstep(1.3, 2.0, q) * (1 - mz)      # 额头、腮帮的横皱：宽而软
    ear = np.linalg.norm((A - [1.36, 0.49, 0.53]) * [1, 1.2, 1.3], axis=1); red = np.maximum(red, 0.9 * sstep(0.34, 0.16, ear))
    vein = ridge(fbm(P * 1.6 + 0.2 * w[:, None], 2, 33), 0.05) * sstep(0.05, 0.35, fbm(P * 1.1, 2, 34)) * far * (1 - front); d += 0.010 * vein + 0.0018 * fbm(P * 18, 2, 37)
    return d, 0.04 + 0.55 * mz + 0.75 * red + 0.04 * w2


CROWN_TOP = {1: 3.50, 2: 3.12, 3: 2.57, 4: 1.78, 5: 1.10}


def sculpt_shell(seed, tier=0, rib=False):
    """头冠的甲、棱、额甲（真实尺寸）：像磨旧的牛角。大面敲打过似的缓坑，细细的竖纹；上沿和棱脊磨亮，甲的上沿往下裂几道豁口。标记是磨亮处，只给预览看。"""
    def fn(P, N):
        a = np.arctan2(P[:, 0], P[:, 2]); r = np.hypot(P[:, 0], P[:, 2]); face = N[:, 0] * np.sin(a) + N[:, 2] * np.cos(a); out = sstep(0.0, 0.35, face + 0.5 * N[:, 1] * np.sign(P[:, 1] - 1.66)); o = P + seed * 7.7 + 0.31; warp = fbm(o * 1.5, 3, 41); u = a * r; z = np.full(len(P), seed + 0.41)
        lump = fbm(o * 2.4, 2, 42); grain = fbm(np.stack([u * 26 + 1.2 * warp, P[:, 1] * 2.0, z], 1), 3, 49); d = 0.018 * lump + 0.016 * fbm(o * 4.5, 2, 43) + 0.0030 * fbm(o * 12, 2, 44) + 0.0014 * grain; tint = 0.07 + 0.05 * lump + 0.03 * grain
        thin = np.abs(face) < 0.45; wid = 0.030; ed = soft.edge_dist(P, thin) / wid + 0.30 * fbm(P * 7, 2, 52); rim = sstep(1.3, 0.5, ed); d = d * (1 - 0.6 * rim) + wid * 0.12 * (np.exp(-((ed - 0.8) / 0.5) ** 2) - 0.8 * np.exp(-((ed - 2.0) / 0.5) ** 2))
        if tier > 1 and not rib:                             # 上沿往下的豁口：中间一长两短，每片甲同一个网格，靠 k 错开
            k = a / 0.27; top = CROWN_TOP[tier] - 0.17 * (1 - np.abs(np.clip(k, -1, 1)) ** 1.8) + 0.03; s = top - P[:, 1]
            for i, (c, L) in enumerate(((0.02, 0.17), (0.22, 0.09), (-0.34, 0.07))):
                c = c + 0.10 * np.sin(seed * 3 + i); w = 0.016 * np.clip(1 - s / L, 0, 1); g = np.exp(-((u - c * 0.27 * r - 0.02 * warp) / (w + 0.004)) ** 2) * sstep(L, L * 0.6, s); d -= 0.032 * g; tint += 0.20 * g
        if rib or not tier:                              # 棱脊磨亮
            crest = np.exp(-(u / 0.022) ** 2) if rib or seed < 25 else 0.0; tint = tint + 0.30 * crest * (0.6 + warp)
        return out * d, np.clip(tint + rim * (0.34 + 0.5 * warp), 0, 1) * (0.35 + 0.65 * out)
    return fn


def sculpt_rim(P, N):
    """眼眶、眼皮（单位尺寸）：绷紧的一圈皮，内沿发红。"""
    r = np.hypot(P[:, 0], P[:, 1]); w = fbm(P * 1.6, 3, 51); return 0.030 * folds(r * 3.0 + 0.5 * w, 0.25) + 0.035 * w, 0.25 + 0.65 * sstep(1.30, 0.95, r) + 0.1 * w


def sculpt_tube(rad, ring, amp):
    """软管似的肉：口须、喷管、喉咙。浅横褶加一两根筋。"""
    def fn(P, N):
        w = fbm(P * 0.9 / rad + 0.3, 2, 61); return rad * amp * (folds(P[:, 1] / (rad * ring) + 0.5 * w, 0.2) + 0.9 * w) + rad * 0.05 * ridge(fbm(P * [1.4 / rad, 0.25 / rad, 1.4 / rad], 2, 63), 0.10), 0.25 + 0.25 * w
    return fn


def sculpt_lip(P, N):
    a = np.arctan2(P[:, 0], P[:, 2]); w = fbm(P * 4, 2, 64); return 0.006 * folds(a * 22 / (2 * np.pi) + 1.4 * w, 0.3) + 0.016 * w, 0.35 + 0.25 * w


def sculpt_sac(P, N):
    """墨囊：绷紧的薄皮，光滑，皮下隐约几根血管；只有根上有放射状的勒痕。"""
    w = fbm(P * 2.2, 3, 71); vein = ridge(fbm(P * 2.6 + 0.3 * w[:, None], 2, 72), 0.05) * sstep(-0.05, 0.3, fbm(P * 1.7, 2, 73)); a = np.arctan2(P[:, 0], P[:, 2]); neck = sstep(-0.05, -0.32, P[:, 1])
    return 0.0035 * vein + 0.008 * w + 0.022 * folds(a * 14 / (2 * np.pi) + w, 0.35) * neck, 0.10 + 0.35 * sstep(0.0, 0.5, w)


def sculpt_tooth(P, N):
    w = fbm(P * [9, 1.6, 9], 3, 81); return 0.020 * w + 0.010 * folds(P[:, 1] * 9 + w, 0.5), 0.35 + 0.65 * sstep(0.1, 0.8, P[:, 1]) + 0.3 * w


def sculpt_core2(P, N):
    w = fbm(P * 4, 3, 91); return 0.03 * w + 0.02 * folds(P[:, 1] * 6 + w, 0.4), 0.1 + 0.1 * w


def sculpt_nerve(P, N):
    w = worley(P * 7 + 0.5 * fbm(P * 5, 2, 92)[:, None], 93); return 0.05 * sstep(0.0, 0.35, w[:, 1]) - 0.02, 0.2 + 0.5 * sstep(0, 0.3, w[:, 1])


# 部件 -> (高模边长，雕刻函数)。甲、吸盘、眼眶、齿按单位尺寸画，边长也是单位尺寸
SCULPT = {"arm_core_near": (0.022, sculpt_core), "arm_core_far": (0.022, sculpt_core), "stump_near": (0.045, sculpt_stump), "stump_far": (0.045, sculpt_stump), "arm_sucker": (0.07, sculpt_sucker), **{f"arm_plate_{c}": (0.050, sculpt_plate(i + 1.0)) for i, c in enumerate(PLATES)},
          "head": (0.0245, sculpt_head), **{f"panel_{k}": (0.0170, sculpt_shell(k * 1.7, k)) for k in TIERS}, **{f"rib_{k}": (0.0160, sculpt_shell(k * 2.3 + 9, k, rib=True)) for k in TIERS}, "brow_mid": (0.016, sculpt_shell(23.0)), "brow_side": (0.016, sculpt_shell(29.0)), "crown_tip": (0.012, sculpt_shell(31.0)),
          "crown_core": (0.08, sculpt_core2), "nerve": (0.02, sculpt_nerve), "lid_up": (0.09, sculpt_rim), "lid_low": (0.09, sculpt_rim), "feeler": (0.014, sculpt_tube(0.08, 0.55, 0.022)), "funnel_1": (0.018, sculpt_tube(0.19, 0.20, 0.04)),
          "funnel_2": (0.018, sculpt_tube(0.17, 0.20, 0.04)), "lip": (0.016, sculpt_lip), "throat": (0.034, sculpt_tube(0.30, 0.30, 0.03)), "ink_sac": (0.022, sculpt_sac), "tooth": (0.05, sculpt_tooth)}


# ===== 装配 =====
BAKE_FLAGS = True               # 烘焙时只有皮肉带「发红」标记；甲上的标记是磨亮，引擎从曲率算，这里只给预览看
FLUSH = ("head", "lip", "feeler", "lid_up", "lid_low", "arm_core_near", "arm_core_far", "stump_near", "stump_far", "arm_sucker", "funnel_1", "funnel_2", "throat", "ink_sac")
CHUNK = 6                       # 肉芯的展开切成几段，图集才放得下


def tube_uv(V, F):
    """肉芯的展开：绕一圈摊平，接缝在背上（甲片底下），沿长向切成几段。"""
    c = V[F]; mid = c.mean(1); am = np.arctan2(mid[:, 0], -mid[:, 2]); th = np.arctan2(c[..., 0], -c[..., 2]); th = am[:, None] + (th - am[:, None] + np.pi) % (2 * np.pi) - np.pi; r = arm_r(c[..., 1] / ARM_L); k = np.minimum((mid[:, 1] / ARM_L * CHUNK).astype(int), CHUNK - 1)
    uv = np.stack([c[..., 1] + 20 * k[:, None], th * 0.88 * r], -1); n = np.cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0]); cap = np.abs(n[:, 1]) > 0.75 * np.maximum(np.linalg.norm(n, axis=1), 1e-20); cap &= mid[:, 1] < 0.9 * ARM_L      # 两头的封口和断口的台阶：平着铺，不混进筒身
    uv[cap] = np.stack([c[cap][..., 0] * np.sign(n[cap, 1])[:, None] + 200 + 20 * np.round(mid[cap, 1:2]), c[cap][..., 2]], -1); uv = uv.reshape(-1, 2); row = np.concatenate([F.reshape(-1, 1), np.round(uv * 1e5)], 1); _, i, inv = np.unique(row, axis=0, return_index=True, return_inverse=True)
    return V[F.reshape(-1)[i]], inv.reshape(-1, 3), uv[i]


def prepare(parts):
    parts["head"] = {q: (h[0], h[1], soft.mirror_join(h[2]), h[3]) for q, h in parts.pop("head_half").items()}
    for n in ("arm_core_near", "arm_core_far"):
        f, i, prims, L = parts[n]["lo"]; parts[n]["lo"] = (f, i, [(m, *tube_uv(V, F)) for m, V, F, _ in prims], L)
    for n, d in parts.items():
        if n in SCULPT:
            f, i, prims, L = d["hi"]; prims = soft.sculpt_cached("eaves_king", n, prims, *SCULPT[n]); d["hi"] = (f, i, prims if n in FLUSH or not BAKE_FLAGS else [(m, V, F, k * 0) for m, V, F, k in prims], L)
    for n in list(parts):                                # 重复的件只在第一次出现时带高模，其余拿低模去挡光就够：同一份低模，同一块贴图
        f, i, prims, L = parts[n]["lo"]; parts[n + "~"] = {"lo": parts[n]["lo"], "hi": ("~" + f, i, [(m, V, F, None) for m, V, F, _ in prims], L)}


def make():
    bones, pl, chains = build(); seen = set()
    for q in pl:
        k = (q.part, q.atlas, q.variant)
        if k in seen:
            q.part += "~"
        seen.add(k)
    pose = {k: hang(chains, bones, **v) for k, v in POSES.items()}; H = lambda *p: HEAD @ T(*p)
    sockets = {"mouth": ("head", H(0, -1.03, 2.05) @ R("x", 94)), "funnel": ("funnel_tip", [b.M for b in bones if b.name == "funnel_tip"][0]), "sac": ("sac", [b.M for b in bones if b.name == "sac"][0]), "nerve": ("nerve", H(0, 0.93, 1.80)), "crown_top": ("crown", H(0, 3.73, 0))}
    notes = {"chains": {c.name: [*c.bones, f"{c.name}_tip"] for c in chains.values()}, "bend_limit": {"joint": 35, "last5": 60}, "sever": {n: [chains[n].bones[2], chains[n].bones[3]] for n in chains if n[-1] in "34"},
             "eyes": {f"eye_{s}{i + 1}": [f"eye_{s}{i + 1}_lid_up", f"eye_{s}{i + 1}_lid_low"] for s in SIDES for i in range(len(EYES))}, "hang_root": 3.0}
    return Asset("eaves_king", bones, pl, prepare=prepare, sockets=sockets, rig_notes=notes, clips={k: (4.0, 15, f) for k, f in pose.items()}, cage=0.05, micro=0.03, lods=(0.45, 0.18, 0.06), lod_err=(0.012, 0.035, 0.09))


# ===== 摆姿势：和效果图对照用，不是正式动作 =====
POSE9 = {2: [(1.02, 2.90, 1.80), (1.22, 2.25, 2.80), (1.32, 1.55, 3.60), (1.55, .75, 4.35), (1.95, .25, 5.00), (2.55, .12, 5.35), (3.10, .45, 5.30)],
         1: [(1.55, 3.45, .90), (2.55, 3.10, 1.9), (3.35, 2.20, 2.8), (3.90, 1.05, 3.4), (4.35, .32, 3.7), (4.85, .45, 3.8), (4.90, 1.15, 3.8)],
         3: [(1.45, 4.05, -.55), (2.50, 4.15, -1.2), (3.45, 3.6, -2.0), (4.25, 2.3, -2.8), (4.85, .95, -3.5), (5.35, .32, -4.0), (5.95, .25, -4.6)],
         4: [(.65, 3.85, -1.35), (1.2, 3.8, -2.4), (1.8, 2.8, -3.5), (2.3, 1.5, -4.2), (2.8, .40, -4.7), (3.5, .18, -4.9), (4.3, .35, -5.0)]}
POSE9 = {f"arm_{s}{k}": [np.array(q) * [x * (1 if s == "l" else 0.97), 1, 1 if s == "l" else 1.04] for q in v] for s, x in SIDES.items() for k, v in POSE9.items()}
# 04.jpg：吊在桥拱底下。每条腕在效果图上的中线（2720 x 1530 的像素），末项是往镜头这边出来多少米（梢上）；长度对不上时只调这个进深
CAM4 = dict(pos=(-14.6, 0.95, -31.0), look=(-20.2, 2.3, -62.0), fov=43, w=2720, h=1530)
HANG_AT = np.array([-20.15, 3.25, -61.0])       # root 的世界位置（离水面 3.25 米），正面朝 +Z
HANG_TILT = (-10, 0, 0)                        # 身子往后仰 10 度
TRACE4 = {"arm_r2": ([(1282, 490), (1222, 540), (1164, 605), (1128, 680), (1120, 745), (1134, 790), (1163, 808), (1192, 796), (1203, 768), (1194, 742)], 2.0), "arm_l2": ([(1425, 488), (1480, 555), (1535, 640), (1588, 696), (1630, 708), (1668, 692), (1684, 660), (1672, 628), (1642, 614)], 2.0),
          "arm_r1": ([(1292, 470), (1306, 530), (1312, 600), (1338, 680), (1345, 740), (1318, 800), (1325, 850), (1355, 878)], 0.5), "arm_l1": ([(1432, 470), (1448, 530), (1455, 600), (1452, 670), (1427, 735), (1445, 790), (1475, 842)], 0.5),
          "arm_r3": ([(1255, 460), (1180, 448), (1110, 405), (1045, 360), (960, 341), (880, 350), (820, 385), (790, 430), (772, 473)], 3.0), "arm_l3": ([(1450, 458), (1530, 460), (1600, 415), (1680, 350), (1770, 320), (1840, 340), (1890, 400), (1912, 460)], 3.0),
          "arm_r4": ([(1250, 380), (1195, 332), (1120, 310), (1050, 330), (1000, 365), (968, 395)], -5.0), "arm_l4": ([(1450, 395), (1510, 330), (1580, 286), (1660, 285), (1730, 315), (1790, 370)], -5.0)}


def unproject(px, z):
    """效果图像素 -> 世界里 z 平面上的点。"""
    e, at = np.array(CAM4["pos"]), np.array(CAM4["look"]); f = at - e; f /= np.linalg.norm(f); s = np.cross(f, (0, 1, 0)); s /= np.linalg.norm(s); u = np.cross(s, f); k = CAM4["h"] / 2 / np.tan(np.radians(CAM4["fov"]) / 2)
    d = f + s * ((px[0] - CAM4["w"] / 2) / k) - u * ((px[1] - CAM4["h"] / 2) / k); return e + d * ((z - e[2]) / d[2])


def tilt(a):
    """身子绕 body 转：静止时的坐标 -> 转过以后的。"""
    return HEAD @ R("x", a[0]) @ R("y", a[1]) @ R("z", a[2]) @ np.linalg.inv(HEAD)


def trace4():
    """把 04 的中线换成 root 静止时的坐标。进深从根到梢加上去，按链长解出加多少。"""
    out = {}
    for n, (px, dz) in TRACE4.items():
        ch = arm_chain(n[4], int(n[5])); o = (tilt(HANG_TILT) @ ch.M)[:3, 3]; q = np.linspace(0, 1, len(px) + 1)[1:]
        pts = lambda k: [unproject(p, HANG_AT[2] + o[2] * (1 - w) + k * dz * (min(w / 0.72, 1) ** 1.3 if abs(dz) == 2.0 else w ** 1.3)) - HANG_AT for p, w in zip(px, q)]; L = lambda k: soft.spline([o, *pts(k)])[1]; a, b = 0.0, 2.2
        for _ in range(18):
            m = (a + b) / 2; a, b = (m, b) if L(m) < ch.len else (a, m)
        out[n] = pts(a)
    return out


POSES = {"king_ref_stand": dict(arms=POSE9, drop=0.5), "king_ref_hang": dict(arms=trace4(), body=HANG_TILT, fit="cut")}


def hang(chains, bones, arms, body=(0, 0, 0), sway=2.5, fit=True, drop=0.0):
    """八条腕各顺着一条曲线，外加一点点从根传到梢的晃动。返回给 clips 用的函数。曲线按 root 在原点写。"""
    rest = {b.name: b.M for b in bones}; par = {b.name: b.parent for b in bones}; loc = {}; hang.info = {}; B = T(0, -drop, 0) @ tilt(body)
    for n, pts in arms.items():
        ch = chains[n]; m0 = B @ ch.M; Ms, bend, k = soft.follow(ch, [m0[:3, 3], *pts], m0[:3, 2], fit=fit); hang.info[n] = (round(float(bend.max()), 1), round(float(k), 2)); up = B @ rest["head"]
        for b, m in zip(ch.bones, Ms):
            loc[b] = np.linalg.inv(up) @ m; up = m
    for s, x in SIDES.items():
        for k in (1, 2):
            ch = chains[f"feeler_{s}{k}"]; r0 = ch.M[:3, 3] + 0.30 * ch.M[:3, 1]; e = (.00, -.08, -.16, -.06) if k == 1 else (.12, .20, .10, .24); q = [ch.M[:3, 3], r0, *[r0 + [x * h, v, w] for h, v, w in zip(e, (-.34, -.70, -1.06, -1.40), (.20, .16, .28, .22))]]; Ms, _, _ = soft.follow(ch, q, ch.M[:3, 2]); up = rest["head"]
            for b, m in zip(ch.bones, Ms):
                loc[b] = np.linalg.inv(up) @ m; up = m

    def fn(t):
        o = {n: m for n, m in loc.items()}; w = 2 * np.pi * t / 4.0
        for j, (n, ch) in enumerate(chains.items()):
            for i, b in enumerate(ch.bones):
                if b in o:
                    f = (0.3 + i / ch.n) * sway / (1 if n[0] == "a" else 0.4); o[b] = o[b] @ R("x", f * np.sin(w - 0.45 * i + 1.7 * j)) @ R("z", 0.6 * f * np.sin(w - 0.45 * i + 2.3 * j + 1))
        o["body"] = np.linalg.inv(rest["root"]) @ T(0, -drop, 0) @ rest["body"] @ R("x", body[0]) @ R("y", body[1]) @ R("z", body[2])
        return o
    return fn


def compare(k):
    """两张：09 的正侧面三视图，和 04 桥下的同机位。"""
    from assets import stone_bridge
    m = k.model("eaves_king"); v = k.Viewer(1240, 860); v.set(sun=(0.35, 0.9, 0.55), sun_col=(2.3, 2.2, 2.05), env=1.5, wet=0.4, exposure=1.5, bg=((0.27, 0.27, 0.25), (0.33, 0.33, 0.31))); g = m.geometry(0, "king_ref_stand", 0.0); rows = []
    for cx, e in ((747, (0, 3.82, 70)), (1747, (-70, 3.82, 0))):
        r = k.ref("concept/09.jpg", w=2720)[470:1330, max(0, cx - 620):max(0, cx - 620) + 1240]; rows.append(k.side(r, v.render([(m, g, None)], e, (0, 3.82, 0), fov=np.degrees(2 * np.arctan(860 / 92 / 2 / 70)), ground=False, shadow_r=9, shadow_at=(0, 4, 0))))
    k.save(k.ROOT / "review/eaves_king_vs_ref.jpg", np.concatenate(rows, 0))
    r = k.ref("concept/04.jpg", w=2720); v = k.Viewer(2720, 1530, ss=1); v.set(**stone_bridge.LIGHT); im = v.render([(m, m.geometry(0, "king_ref_hang", 0.0), T(*HANG_AT)), *[(b, b.geometry(0), X) for b, X in stone_bridge.scene(k)]], CAM4["pos"], CAM4["look"], fov=CAM4["fov"], ground=False, **stone_bridge.SHADOW)
    x0, y0, x1, y1 = 700, 150, 2000, 950; k.save(k.ROOT / "review/eaves_king_vs_ref_04.jpg", k.side(r[y0:y1, x0:x1], im[y0:y1, x0:x1]))


BUDGET_MB = 45                  # Boss 十二米、三套贴图；网格 21 MB 里 16.5 万三角的蒙皮数据占大头
VIEW = dict(at=(0, 3.9, 0), dist=24, h=4.5, fov=28, r=9)


def measure(geo):
    """检查用：名字 -> (量出来的, 设计值, 允许误差)，米。"""
    g = lambda a: np.concatenate([x[0] for x in geo if x[5]["name"].endswith("#" + a)]); c = g("crown"); arm = g("arm")
    reach = [np.linalg.norm(arm - arm_chain("l", k).M[:3, 3], axis=1)[(arm - arm_chain("l", k).M[:3, 3]) @ arm_chain("l", k).M[:3, 1] > 0.98 * np.linalg.norm(arm - arm_chain("l", k).M[:3, 3], axis=1)].max() for k in ARMS]
    return {"头冠宽（连外翻的棱尖；设计 3.4 是壳面，09.jpg 上量连棱尖是 3.6）": (np.ptp(c[:, 0]), 3.60, 0.20), "头冠高（冠沿到顶）": (c[:, 1].max() - c[:, 1].min(), 3.9, 0.35), "全高（站姿）": (c[:, 1].max(), 8.3, 0.2), **{f"腕 {k} 长": (r, ARMS[k][4], 0.12) for k, r in zip(ARMS, reach)}}
