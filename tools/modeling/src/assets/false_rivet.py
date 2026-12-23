"""假铆钉：部件摆放、骨骼、收起姿势。单位米，+Y 上，+Z 前（眼睛那面），左侧是 +X。尺寸依据 DESIGN.md 1.4-3，关节位置和动画会话的 blockout.json 对成一份。"""
import numpy as np

from pipeline.assemble import Asset, Bone, Place
from ._concept07 import at, overrides, side_by_side
from pipeline.xf import R, S, T, apply, bone_frame

BASE = 0.28                     # 站着时帽底离地
EYE = T(0, BASE - 0.0533, 0)    # 眼珠和上眼皮的转轴：贴着帽面的那个球的球心
LID_LOW = T(0, BASE - 0.0393, 0)
SIDES = {"l": 1, "r": -1}
LEG = [(0.100, 0.288), (0.220, 0.322), (0.262, 0.164), (0.300, 0.0)]       # 短根、上节、下节、脚尖：离轴多远、离地多高
SEG = ("coxa", "upper", "lower")
VIEW = dict(at=(0, 0.2, 0), dist=1.75, h=0.5, fov=20, r=0.5)


def compare(k):
    m = k.model("false_rivet"); eye = {"eyelid_up": R("x", -7), "eyelid_low": R("x", 4.5)}; box = (1350, 1130, 1830, 1320); flat = {**eye, **overrides(make().bones, folded()), "body": T(0, -BASE, 0), "pin": T(0, 0.3, 0) @ S(0.01)}
    side_by_side(k, "false_rivet", box, [(m, m.geometry(0, override=eye), at(box, 1454, 1285) @ R("y", 14)), (m, m.geometry(0, override={**eye, "eye_ball": R("y", -5)}), at(box, 1640, 1295) @ R("y", -14)), (m, m.geometry(0, override=flat), at(box, 1754, 1267))], scale=3.0)


def measure(geo):
    c = np.concatenate([g[0] for g in geo if g[5]["name"].endswith("iron_cast")]); c = c[c[:, 1] > BASE + 0.001]; a = np.concatenate([g[0] for g in geo])
    return {"钉帽直径": (np.ptp(c[:, 0]), 0.34, 0.01), "站高": (a[:, 1].max(), 0.41, 0.01), "脚尖落地": (a[:, 1].min(), 0.0, 0.004)}


def check_clip(k):
    """收腿：四条腿的每个顶点都要在帽子里面，从外面一点也看不见。"""
    if k.clip != "rivet_folded":
        return
    q = np.concatenate([g[0] for g in k.m.geometry(0, override={"pin": T(0, -0.1, 0)}) if g[5]["name"].endswith("iron_cast")]); q = q[(np.hypot(q[:, 0], q[:, 2]) < 0.0345) & (q[:, 1] < BASE + 0.02)]
    k.report(q[:, 1].max() > BASE - 0.0065, "钉杆伸出 0.1 还连着帽底", f"杆顶相对帽沿 {(q[:, 1].max() - BASE) * 1000:.1f} 毫米")
    geo = k.m.geometry(0, k.clip, 0.0); p = np.concatenate([g[0] for g in geo if g[5]["name"].endswith("keratin")]) - [0, BASE, 0]; r = np.hypot(p[:, 0], p[:, 2])
    cap = 0.170 * np.sqrt(np.maximum(0, 1 - np.maximum(0, (p[:, 1] - 0.004) / 0.1265) ** 2)); k.report((cap - r).min() > 0 and p[:, 1].min() > -0.012, "收腿后藏进帽底", f"离帽面最近 {(cap - r).min() * 1000:.1f} 毫米，最低点低于帽沿 {-p[:, 1].min() * 1000:.1f} 毫米")


def leg_points(side, i):
    """i：1 前、2 后。方位 45 度。"""
    a = np.radians(45 if i == 1 else 135); d = np.array([SIDES[side] * np.sin(a), 0, np.cos(a)])
    return [d * r + [0, y, 0] for r, y in LEG]


def folded():
    """四条腿收进帽底：三节在帽沿里侧来回叠，一条占四分之一圈。返回 骨骼 -> 相对父骨骼的矩阵。"""
    out = {}
    for s in SIDES:
        for i in (1, 2):
            p0 = leg_points(s, i); a = np.degrees(np.arctan2(p0[0][0], p0[0][2])); at = lambda r, az, h: np.array([r * np.sin(np.radians(a + az)), BASE + h, r * np.cos(np.radians(a + az))])
            L = [np.linalg.norm(p0[k + 1] - p0[k]) for k in range(3)]; p = [p0[0] - [0, 0.008 - H_FOLD, 0]]
            for k, (r, sign) in enumerate(((0.133, -1), (0.131, 1), (0.134, -1))):          # 下一个关节落在半径 r 的圈上，左右来回
                q = p[-1]; rq = np.hypot(q[0], q[2]); az = np.degrees(np.arctan2(q[0], q[2])) - a
                d = np.degrees(np.arccos((rq ** 2 + r ** 2 - L[k] ** 2) / (2 * rq * r))); p.append(at(r, az + sign * d, H_FOLD))
            par = T(0, BASE, 0)
            for k, seg in enumerate(SEG):
                m = bone_frame(p[k], p[k + 1]); out[f"leg_{s}{i}_{seg}"] = np.linalg.inv(par) @ m; par = m
    return out


H_FOLD = 0.022


def facing(c, sign):
    """只留背对（1）球心的面：眼珠、眼皮的背面和侧棱永远看不见。"""
    return lambda p, n: sign * ((p - c[:3, 3]) * n).sum(1) > 0.3 * np.linalg.norm(p - c[:3, 3], axis=1)


OUT = lambda p, n: ((p - EYE[:3, 3]) * n).sum(1) > -0.6 * np.linalg.norm(p - EYE[:3, 3], axis=1)     # 细圆条贴在曲面上，朝里那一面不要
AROUND = lambda p, n: p[:, 0] * n[:, 0] + p[:, 2] * n[:, 2] > -0.6 * np.hypot(p[:, 0], p[:, 2])           # 螺纹贴着钉芯的那一面不要


def no_floor(p, n):
    """眼珠后面的槽底看不见，不要：粗的几级减面后它会戳穿眼珠。"""
    q = p - EYE[:3, 3]; h = p[:, 1] - BASE
    return ~((np.linalg.norm(q, axis=1) < 0.1798) & (h > 0.0573) & (h < 0.0927) & (np.abs(np.arctan2(p[:, 0], p[:, 2])) < 0.88))


def socket(p, m):
    """眼窝里的肉：不透光、不发红，陷在铁壳里，越往两头越黑。"""
    a = np.arctan2(np.abs(p[:, 0]), p[:, 2]); m = m.copy(); m[:, 1] *= np.interp(a, [0.60, 0.80], [0.32, 0.06]); m[:, 2:] = 0
    return m


flat = lambda *c: lambda p, m: np.tile(np.array(c, float), (len(m), 1))          # 远景替身的遮罩：直接用近一级的平均值，换级时颜色不跳


def unfold(parts):
    """补两刀展开的接缝，不然自己叠自己：眼槽凹下去的那片和帽顶分开，螺纹每半圈断一次。"""
    def cut(name, pick):
        q = parts[name]["lo"][2]
        for i, (mat, V, F, uv) in enumerate(q):
            f = pick(V[F].mean(1)); vs, k = np.unique(F[f], return_inverse=True); F = F.copy(); F[f] = k.reshape(-1, 3) + len(V)
            q[i] = (mat, np.concatenate([V, V[vs]]), F, np.concatenate([uv, uv[vs] + 9]))
    cut("cap", lambda c: (c[:, 2] > 0.03) & (np.hypot(c[:, 0], c[:, 2]) < 0.170 * np.sqrt(np.maximum(0, 1 - np.maximum(0, (c[:, 1] - 0.004) / 0.1265) ** 2)) - 0.012) & (c[:, 1] < 0.0950))
    cut("pin_thread", lambda c: c[:, 0] > 0)
    q = parts["eye_corner"]["lo"][2]            # 眼角的红肉照球面摊成整片，不切碎
    for i, (mat, V, F, uv) in enumerate(q):
        _, a, b = np.unique(np.round(V, 6), axis=0, return_index=True, return_inverse=True); V, F = V[a], b.reshape(-1)[F]; d = V - (EYE[:3, 3] - [0, BASE, 0]); q[i] = (mat, V, F, 0.18 * np.stack([np.arctan2(d[:, 0], d[:, 2]), np.arctan2(d[:, 1], np.hypot(d[:, 0], d[:, 2]))], 1))


def make():
    bones, pl = [], []
    B = lambda n, p, M: bones.append(Bone(n, p, M))
    cap = T(0, BASE, 0)
    B("root", None, np.eye(4)); B("body", "root", cap); B("cap", "body", cap)
    pl.append(Place("cap", cap, "cap", group="cap", tex=1.3, fastener=True, keep=no_floor))      # 装成铆钉，根部要有那圈积锈
    pl.append(Place("cap_flesh", cap, "body", group="under", tex=0.7, lod_max=2, keep=lambda p, n: n[:, 1] < 0.5))
    B("eye_ball", "cap", EYE); pl.append(Place("eye_ball", EYE @ R("x", -45.6), "eye_ball", group="eye_ball", tex=1.5, uv_r=0.035, keep=facing(EYE, 1)))
    for n, c in (("eyelid_up", EYE), ("eyelid_low", LID_LOW)):
        B(n, "cap", c); pl.append(Place(n, cap, n, group=n, keep=facing(c, 1)))          # 每一级都要：装铆钉时闭着眼，远处也不能露馅
    pl.append(Place("eye_rim", cap, "cap", group="eye_rim", lod_max=0, keep=OUT, mask=socket))
    pl.append(Place("eye_corner", cap, "cap", group="eye_rim", lod_max=1, uv="pane", keep=facing(EYE, 1), mask=socket))
    pl.append(Place("slot_lip", cap, "cap", group="slot_lip", lod_max=1, keep=OUT))
    pin = T(0, 0.35, 0); B("pin", "body", pin)
    for n in ("pin_neck", "pin_rod", "pin_thread", "drill_core"):
        pl.append(Place(n, pin, "pin", group="pin", lod_max=2 if n != "drill_core" else 0, keep=AROUND if n == "pin_thread" else (lambda p, n: np.abs(n[:, 1]) < 0.9) if n == "pin_rod" else None))
    pl.append(Place("far_pin", pin, "pin", group="far", tex=0.3, lod_min=3, mask=flat(0.66, 0.67, 0, 0.13), keep=lambda q, f: np.abs(f[:, 1]) < 0.95))
    for i in range(3):
        a = 120 * i; m = R("y", a) @ T(0, 0.09, 0.022); m = T(*m[:3, 3])        # 骨骼朝向和模型轴一致，照 blockout
        B(f"drill_{i + 1}", "pin", m); pl.append(Place("drill", m @ R("y", a), f"drill_{i + 1}", group="pin", lod_max=1, keep=lambda p, n: n[:, 1] < 0.9))
    for s in SIDES:
        for i in (1, 2):
            p = leg_points(s, i); par = "body"
            for k, seg in enumerate(SEG):                        # 前两节根部的端盖埋在里面，不要
                n = f"leg_{s}{i}_{seg}"; m = bone_frame(p[k], p[k + 1]); B(n, par, m); pl.append(Place(f"leg_{seg}", m, n, group="leg", lod_max=2, keep=None if k == 2 else lambda q, f, y=m[:3, 1]: f @ y > -0.9))
                pl.append(Place(f"far_{seg}", m, n, group="far", tex=0.3, lod_min=3, mask=flat(0.80, 0.84, 0.61, 0.07), keep=lambda q, f, y=m[:3, 1]: abs(f @ y) < 0.9)); par = n         # 最远一级换成三棱柱，不然只剩帽子在滑
            B(f"leg_{s}{i}_foot", par, T(*p[3]))
    return Asset("false_rivet", bones, pl, prepare=unfold, res=1024, sockets={"drill_point": ("pin", T(0, 0.058, 0))}, cage=0.007, micro=0.006,
                 lods=(0.5, 0.2, 0.08), lod_err=(0.002, 0.006, 0.015),
                 rig_notes={"forward": "+Z", "up": "+Y", "units": "m", "variants": {"copper": {"materials/iron_cast": "materials/copper_aged"}}, "instanced": True,
                            "limits_deg": {"eyelid_up": {"x": [-10, 0]}, "eyelid_low": {"x": [0, 10]}, "eye_ball": {"y": [-35, 35], "x": [-3, 3]}}},
                 clips={"rivet_folded": (1.0, 1, lambda t: folded())})
