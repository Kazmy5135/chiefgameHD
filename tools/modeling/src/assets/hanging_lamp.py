"""挂檐灯：部件摆放、骨骼、装灯姿势。单位米，+Y 上，+Z 前（瞳孔那面），左侧是 +X。静止姿态是张开站在地上，颈链竖直向上。
尺寸依据 DESIGN.md 1.4-2 和效果图 07，关节位置和动画会话的 blockout.json 对成一份。"""
import numpy as np

from pipeline.assemble import Asset, Bone, Place
from ._concept07 import at, overrides, side_by_side, sunk
from ._cast import refine
from ._soft import fbm, sstep
from pipeline.xf import R, S, T, apply, bone_frame

TOP, RIM = 0.60, 0.40            # 灯帽顶、灯帽下沿
SAC = np.array([0, 0.27, 0])     # 囊部件的原点
HUB = 0.30                       # 囊的转轴高度，在囊的中段：歪的时候原地转，不会甩出去撞肋条
TILT = ((1.0, 25), (1.1, 20), (1.2, 12))      # 装灯时能用到的极限：(胀多少, 两轴同时各歪多少度)
SIDES = {"l": 1, "r": -1}
AZ = (22.5, 67.5, 112.5, 157.5)
LEG = [(0.225, 0.400), (0.4245, 0.352), (0.550, 0.177), (0.604, 0.0)]          # 肋条四个点：离轴、离地。三节长 0.205 / 0.215 / 0.185
SHUT = [(0.225, 0.0), (0.243, -0.204), (0.206, -0.416), (0.060, -0.530)]       # 合拢成灯笼时，相对灯帽下沿：尖头往里收，托住喷口
SEG = ("upper", "mid", "lower")
PITCH, TIGHT = 0.10, 0.038       # 颈链每节多长；装灯时套紧到多长
LIFT = 0.030                      # 爪座比最后一节的关节高多少，让开那只链环
PUPIL = (-0.025, 0.095, 0.0135)   # 瞳孔：正中比转轴低多少、半高、半宽
VIEW = dict(at=(0, 0.78, 0), dist=4.6, h=0.6, fov=24, r=1.2)


def radial(side, az):
    a = np.radians(az); return np.array([SIDES[side] * np.sin(a), 0, np.cos(a)])


def rib(side, az, pts):
    d = radial(side, az); p = [d * r + [0, y, 0] for r, y in pts]
    return p, [bone_frame(p[k], p[k + 1], d if k < 2 or abs(p[k + 1][1] - p[k][1]) > 0.05 else (0, 1, 0)) for k in range(3)]


def pupil_skin(p):
    """横向离正中越远越跟着自己那边的骨头走；上下两个尖不动，张开还是一条杏仁形。"""
    d = p - SAC; a = np.arctan2(d[:, 0], d[:, 2]); v = np.clip((d[:, 1] - PUPIL[0]) / PUPIL[1], -1, 1); w = PUPIL[2] * (0.05 + 0.95 * (1 - v * v) ** 0.8) / np.hypot(d[:, 0], d[:, 2])
    k = np.clip(np.abs(a) / w, 0, 1) * (1 - v * v) ** 0.8; left = a > 0
    return ["sac", "pupil_l", "pupil_r"], np.stack([1 - k, k * left, k * ~left], 1)


def net(p, n, seed, wide, high, warp):
    """一张闭合的血管网：球面上撒点，血管走两格的交界，天然是三岔口。返回 (鼓多高 米, 发红 0-1)。每条粗细不同，走线带弯。"""
    rng = np.random.default_rng(seed); k = np.arange(n) + 0.5; y = 1 - 2 * k / n; t = np.pi * (1 + 5 ** 0.5) * k; c = np.stack([np.sqrt(1 - y * y) * np.sin(t), y, np.sqrt(1 - y * y) * np.cos(t)], 1)
    c += rng.normal(0, 0.30 / np.sqrt(n / 16), c.shape); c /= np.linalg.norm(c, axis=1, keepdims=True); c = np.concatenate([[[0, -0.05, 1.0]], c[c @ [0, 0, 1.0] < 0.86]])          # 正前方留一整格给瞳孔
    q = p / np.array([0.162, 0.190, 0.162]); q = q / np.linalg.norm(q, axis=1, keepdims=True); q = q + warp * np.stack([fbm(q * 2.6 + 9 * i, 1, seed + i) for i in range(3)], 1)
    d = ((q[:, None] - c[None]) ** 2).sum(2); near = np.argsort(d, 1)[:, :4]; d1 = np.take_along_axis(d, near[:, :1], 1); out = np.zeros(len(p))
    for j in range(1, 4):
        a, b = near[:, 0], near[:, j]; e = (np.take_along_axis(d, near[:, j:j + 1], 1) - d1)[:, 0] / (2 * np.linalg.norm(c[a] - c[b], axis=1)) * 0.162
        g = np.sin(np.minimum(a, b) * 12.9898 + np.maximum(a, b) * 78.233 + seed) * 43758.5453 % 1.0; w = wide * (0.75 + 0.5 * g); out = np.maximum(out, np.exp(-(e / w) ** 2) * (0.8 + 0.2 * g))
    return out * high, out


def veins(parts):
    """灯囊的血管：粗的一张网鼓在面上，细的一张浅网时有时无。只动高模外皮，烘进法线，同时写进发红的通道。"""
    q = parts["sac"]["hi"][2]
    for i, (mat, V, F, uv) in enumerate(q):
        V, F, N = refine(V, F, 1); p = V + [0, 0.018, 0]; skin = (p * N).sum(1) > 0
        h, a = np.zeros(len(V)), np.zeros(len(V)); big, ba = net(p[skin], 20, 5, 0.0058, 0.0034, 0.20); small, sa = net(p[skin], 64, 11, 0.0030, 0.0011, 0.16)
        fade = sstep(0.0, 0.25, fbm(p[skin] * 16, 2, 3)); clear = sstep(0.022, 0.045, np.hypot(p[skin][:, 0], np.maximum(0, np.abs(p[skin][:, 1] + 0.007) - 0.085)) + 9 * (p[skin][:, 2] < 0))
        h[skin] = np.maximum(big, small * fade) * clear; a[skin] = np.maximum(np.minimum(1, 1.35 * ba), 0.6 * sa * fade) * clear; q[i] = (mat, V + N * h[:, None], F, a[:, None])


def ribs_to(pts):
    """八条肋摆到给定的四个点（离轴、相对灯帽下沿的高）。返回 骨骼 -> 相对父骨骼的矩阵。"""
    out = {}
    for s in SIDES:
        for i, az in enumerate(AZ):
            _, ms = rib(s, az, [(r, RIM + y) for r, y in pts]); up = T(0, TOP, 0)
            for k, seg in enumerate(SEG):
                out[f"leg_{s}{i + 1}_{seg}"] = np.linalg.inv(up) @ ms[k]; up = ms[k]
    return out


def disguise():
    """装灯：肋条合拢成护栏，颈链一节节套紧。"""
    return {**ribs_to(SHUT), **{n: T(0, TIGHT, 0) for n in [f"neck_{i:02d}" for i in range(2, 10)] + ["neck_tip"]}}


HANG = [(0.225, 0.0), (0.4298, 0.008), (0.606, -0.115), (0.692, -0.279)]        # 效果图里张开吊着的样子


def compare(k):
    m = k.model("hanging_lamp"); b = make().bones; box = (1430, 290, 2160, 850); low = T(0, -RIM, 0); wide = lambda d: {"pupil_l": R("y", d), "pupil_r": R("y", -d)}
    side_by_side(k, "hanging_lamp", box, [(m, m.geometry(0, override=overrides(b, disguise())), at(box, 1540, 526) @ R("y", 22.5) @ low), (m, m.geometry(0, override={**overrides(b, ribs_to(HANG)), **wide(0)}), at(box, 1899, 692) @ R("y", 17) @ low)], tilt=6.0)


def measure(geo):
    a = np.concatenate([g[0] for g in geo]); e = np.concatenate([g[0] for g in geo if g[5]["name"].endswith("enamel_black")]); q = np.concatenate([g[0] for g in geo if g[5]["name"].endswith("flesh_sac")])
    return {"灯帽直径": (np.ptp(e[:, 0]), 0.60, 0.012), "囊直径": (np.ptp(q[:, 0]), 0.324, 0.02), "伸开垂长": (a[:, 1].max() - 0.0, 1.67, 0.02), "脚尖落地": (a[a[:, 0] > 0.4][:, 1].min(), 0.0, 0.006)}


def sac_gap(m, clip, tilt):
    """囊到肋条的最小距离，米；陷进去是负数。沿着从囊心出发的方向量。囊底肉瓣和肋条里的筋同一种材质，分不开，TILT 里的角度是另外量过的。"""
    from scipy.spatial import cKDTree
    geo = m.geometry(0, clip, 0.0, override={"sac": tilt}); kind = lambda g: g[5]["name"].split("/")[-1].split("#")[0]
    fill = lambda n, k: np.concatenate([(t[:, 0] * i + t[:, 1] * j + t[:, 2] * (k - i - j)) / k for g in geo if kind(g) == n for t in [g[0][g[4]]] for i in range(k + 1) for j in range(k + 1 - i)])
    thin = lambda p: p[np.unique(np.round(p / 0.005).astype(int), axis=0, return_index=True)[1]]
    rib = thin(fill("iron_cast", 8)); rib = rib[rib[:, 1] < RIM - 0.015]; q = thin(fill("flesh_sac", 2)); c = (q.max(0) + q.min(0)) / 2; q, d = q - c, rib - c; r, n = np.linalg.norm(q, axis=1), np.linalg.norm(d, axis=1)
    i = cKDTree(q / r[:, None]).query(d / n[:, None], k=4)[1]; return float((n - r[i].max(1)).min())


def check_clip(k):
    if k.clip != "lamp_folded":
        return
    worst = min((sac_gap(k.m, k.clip, S(s) @ R("z", a * x) @ R("x", a * y)), s, a) for s, a in TILT for x, y in ((1, 1), (1, -1)))
    k.report(worst[0] > 0.005, "囊胀着歪着都不碰肋条", f"最近 {worst[0] * 1000:.1f} 毫米，在胀到 {worst[1]:.0%}、两轴各 {worst[2]} 度时")
    p = np.concatenate([g[0] for g in k.m.geometry(0, k.clip, 0.0)]); h = np.ptp(p[:, 1]); w = np.hypot(p[:, 0], p[:, 2]).max() * 2
    k.report(abs(h - 1.25) < 0.06, "装灯垂长 1.25", f"{h:.3f}"); k.report(w < 0.62, "装灯时肋条不超出灯帽", f"最宽 {w:.3f}")


def make():
    bones, pl = [], []
    B = lambda n, p, M: bones.append(Bone(n, p, M))
    top = T(0, TOP, 0); B("root", None, np.eye(4)); B("body", "root", top)
    for n, g, t, m in (("shade", "shade", 1.0, 9), ("shade_cap", "shade", 1.0, 9), ("shade_rivet", "shade", 1.4, 1), ("shade_stud", "shade", 1.4, 0), ("hoop", "shade", 0.8, 1), ("mantle", "shade", 0.6, 2)):
        pl.append(Place(n, top, "body", group=g, tex=t, lod_max=m, keep=None))
    # 颈链：骨骼从灯帽往上长，相邻两环转 90 度
    par = "body"
    for i in range(9):
        n = f"neck_{i + 1:02d}"; m = T(0, TOP + PITCH * i, 0); B(n, par, m); turn = m @ R("y", 90 * (i % 2)); v = i % 2
        pl += [Place("link" if v else "link_red", turn, n, group=f"link{v}", tex=0.9), Place("gristle", m, n, group="gristle", tex=0.6, lod_max=2, mask=sunk(0.12))]; par = n
    tip = T(0, TOP + PITCH * 9, 0); B("neck_tip", par, tip); pl.append(Place("hook_post", tip @ T(0, LIFT, 0), "neck_tip", group="hook"))
    for i in range(3):
        m = R("y", 120 * i) @ T(0, 0, 0.022); m[1, 3] = TOP + PITCH * 9 + LIFT + 0.03; B(f"hook_{i + 1}", "neck_tip", m); pl.append(Place("hook", m, f"hook_{i + 1}", group="hook"))
    # 肋条
    for s in SIDES:
        for i, az in enumerate(AZ):
            p, ms = rib(s, az, LEG); par = "body"
            for k, seg in enumerate(SEG):
                n = f"leg_{s}{i + 1}_{seg}"; m = ms[k]; B(n, par, m); par = n
                for part, t, lm in ((("rib_upper", 1, 9), ("rib_root", 1, 2), ("rib_sinew", 0.6, 1)), (("rib_mid", 1, 9), ("rib_knee", 1, 2), ("rib_pin", 1.2, 1), ("rib_sinew", 0.6, 1)), (("rib_tip", 1, 9), ("rib_ankle", 1, 2), ("rib_pin2", 1.2, 1)))[k]:
                    q = m if part != "rib_sinew" else m @ T(0, 0, -0.0165) @ S(1, 1.0 if k == 0 else 1.05, 1)
                    pl.append(Place(part, q, n, group="rib", tex=t, lod_max=lm, mask=sunk(0.08) if part == "rib_sinew" else None))
            B(f"leg_{s}{i + 1}_foot", par, T(*p[3]))
    # 灯囊
    ctr = T(*SAC); B("sac", "body", T(0, HUB, 0)); pl += [Place("sac", ctr, "sac", group="sac", tex=1.6)]; pl.append(Place("sac_ring", ctr, "sac", group="valve", tex=0.8, lod_max=2))
    for s in SIDES:
        B(f"pupil_{s}", "sac", ctr)
    pl += [Place("pupil", ctr, "sac", group="pupil", tex=1.0, skin=pupil_skin, keep=lambda p, n: ((p - SAC) * n * [1, 0, 1]).sum(1) > 0), Place("pupil_lip", ctr, "sac", group="pupil", tex=1.0, skin=pupil_skin, lod_max=1, mask=sunk(0.12))]
    for i in range(4):
        a = np.radians(45 + 90 * i); d = np.array([np.sin(a), 0, np.cos(a)]); p = d * 0.045 + SAC - [0, 0.172, 0]; m = bone_frame(p, p + [0, -1, 0] + 0.16 * d, d); B(f"valve_{i + 1}", "sac", m)
        pl += [Place(q, m @ S(1.10, 0.98, 1.10), f"valve_{i + 1}", group="valve", tex=0.8, near=0.7, lod_max=2) for q in ("valve_a", "valve_b")]
    return Asset("hanging_lamp", bones, pl, prepare=veins, res=2048, cage=0.006, micro=0.008, lods=(0.5, 0.22, 0.08), lod_err=(0.0015, 0.005, 0.014), rig_notes={"forward": "+Z", "up": "+Y", "units": "m", "sac_tilt": [list(t) for t in TILT], "limits_deg": {"pupil_l": {"y": [0, 20]}, "pupil_r": {"y": [-20, 0]}, "valve": {"x": [0, 80]}, "hook": {"x": [0, 60]}}},
                 clips={"lamp_folded": (1.0, 1, lambda t: disguise())},
                 sockets={"hang": ("neck_tip", tip @ T(0, LIFT + 0.075, 0)), "light": ("sac", ctr), "pour": ("sac", T(0, 0.02, 0))})
