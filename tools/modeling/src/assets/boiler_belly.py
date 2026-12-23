"""躺倒的大炉筒，人能走进去。原点在筒轴正下方的水面，+Z 是敞口，尺寸照灰模 L.belly。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R, T, S

CY = 2.6                                            # 筒轴离水
RINGS = [-6.6 + 2.2 * i for i in range(7)]          # 七圈箍
BAY = [z + 1.0 for z in RINGS[:-1]]                 # 相邻两圈箍之间那排板的中线；板缝藏在箍的扁铁底下
HOLES = {"shaft_1": (0.75, -5.4, 0.19), "shaft_2": (0.97, -4.27, 0.19), "shaft_3": (0.70, -3.2, 0.22), "shaft_4": (1.00, -2.0, 0.12), "shaft_5": (0.80, -0.9, 0.16), "shaft_6": (0.72, 0.5, 0.12)}   # 角（弧度）、轴向、半径
# 每排六块板的中心角 -> 哪种板。效果图 03 里数得到的缝：30、150 度隔排，90、338 度隔排
SKINS = [
    {30: "hole_1", 90: "skin_seam", 150: "skin_seam", 210: "skin_a", 270: "skin_b", 330: "skin_a"},
    {30: "hole_2", 90: "skin_seam", 150: "skin_b", 210: "skin_a", 270: "skin_seam", 330: "skin_seam_off"},
    {30: "hole_3", 90: "skin_a", 150: "skin_seam", 210: "skin_b", 270: "skin_seam", 330: "skin_b"},
    {30: "hole_4", 90: "skin_b", 150: "skin_a", 210: "skin_b", 270: "skin_seam", 330: "skin_seam_off"},
    {30: "skin_seam", 90: "skin_a", 150: "skin_seam", 210: "skin_b", 270: "skin_seam", 330: "skin_a"},
    {30: "skin_b", 90: "skin_seam", 150: "skin_a", 210: "skin_seam", 270: "skin_b", 330: "skin_seam"},
]
SEAM_AT = {"skin_seam": 0.0, "skin_seam_off": 8.0, "hole_1": 0.0, "hole_3": 0.0}      # 缝离板中心几度
PIPES = [(-3.32, -1.60, 6.0), (-3.565, -0.95, 4.0)]       # x、y（相对筒轴）、断头的 z
BAND = -0.36                                        # 管箍在每圈肋后面多少
HOLE_Y = -0.5                                       # 圆门中心在筒轴下面多少
HINGE = (-1.50, 2.1 - CY, -6.64)
VIEW = dict(at=(0, 2.4, 0), dist=27, h=9, fov=30, r=11)


def on_wall(deg, z, r, inward=True):
    """贴在筒面上：局部 +Y 朝里（或朝外），局部 Z 沿筒轴。"""
    a = np.radians(deg); return T(r * np.cos(a), r * np.sin(a), z) @ R("z", deg + (90 if inward else -90))


radial = lambda c, n: (n[:, 0] * c[:, 0] + n[:, 1] * (c[:, 1] - CY)) / np.hypot(c[:, 0], c[:, 1] - CY)       # 面朝外多少
hidden_back = {"rib_flat": lambda c, n: radial(c, n) < 0.7, "rib_leg": lambda c, n: radial(c, n) < 0.7, "hoop": lambda c, n: radial(c, n) > -0.3}      # 贴着筒壁的背面不要


def occlusion(where, value):
    """where(点) 挑出的地方，遮蔽直接填 value。板缝里头填 0：缝比烘焙罩宽不了多少，烘不准，掠着看会发白。"""
    def mask(p, m):
        m = m.copy(); m[where(p), 1] = value; return m
    return mask


ALL = lambda p: np.full(len(p), True)
CORE, CORE_FAR = occlusion(ALL, 0.0), occlusion(ALL, 0.85)      # 夹层：近处只在缝里露一线；远处减面后会从板里露出来，得和板一样亮
END_WALL = occlusion(lambda p: (p[:, 2] < -6.905) & (p[:, 2] > -6.940), 0.0)         # 端板的侧壁：板厚 -6.89 到 -6.95
END_BACK = occlusion(lambda p: p[:, 2] > -6.949, 0.0)                                # 背面盖板朝筒里的那面


def shell(P):
    for i, (z, row) in enumerate(zip(BAY, SKINS)):
        piece = f"shell_{i // 2}"
        for deg, skin in row.items():
            P(piece, (skin,), T(0, 0, z) @ (np.eye(4) if skin.startswith("hole") else R("z", deg)), kind="skin")
            if skin in SEAM_AT:
                at = T(0, 0, z) @ R("z", deg + SEAM_AT[skin])
                P(piece, ("strap",), at, kind="ribs", lod_max=2); P(piece, ("seam_rivet",), at, tex=1.3, lod_max=1); P(piece, ("strap_rivet",), at, tex=1.3, lod_max=0)
    # 两头的短板：整板压窄，藏在卷边和角铁后面
    for piece, z0, z1 in (("shell_0", -6.95, -6.7), ("shell_2", 6.5, 6.95)):
        for deg in range(30, 390, 60):
            P(piece, ("skin_b",), T(0, 0, (z0 + z1) / 2) @ R("z", deg) @ S(1, 1, (z1 - z0) / 2.2), kind="skin")
    torn = {1: ("rib_flat_1", "rib_leg_1", "hoop_1"), 2: ("rib_flat", "rib_leg_2", "hoop_2")}
    for i, z in enumerate(RINGS):
        piece = f"shell_{min(2, (i + 1) // 3)}"
        for k in range(7):
            for n in torn[i] if k == 1 and i in torn else ("rib_flat", "rib_leg", "hoop"):
                P(piece, (n,), T(0, 0, z) @ (np.eye(4) if n[-1].isdigit() else R("z", (k + 0.375) * 360 / 7)), kind="ribs", keep=hidden_back[n.rstrip("_12")])
        P(piece, ("rib_rivet",), T(0, 0, z), tex=1.4, lod_max=1, touch=0.45); P(piece, ("rib_rivet_far",), T(0, 0, z), lod_min=2, touch=0.45); P(piece, ("hoop_rivet",), T(0, 0, z), lod_max=0)
    for deg in range(30, 390, 60):
        P("shell_2", ("mouth",), R("z", deg), kind="ribs")
    P("shell_1", ("core",), kind="skin", tex=0.05, mask=CORE, lod_max=0); P("shell_1", ("core",), kind="skin", tex=0.05, variant=1, mask=CORE_FAR, lod_min=1)
    for n, (a, z, r) in HOLES.items():
        for ring, lift in (("hole_ring", 0.02 * (n == "shaft_2")), ("hole_ring_out", 0)):      # 2 号骑在箍上，里圈垫高，压住断开的肋
            P(f"shell_{0 if z < -2.3 else 1}", (ring,), on_wall(np.degrees(a), z, 4.0 - lift) @ S(r, 1, r), tex=1.4, lod_max=2)


def end(P):
    P("end", ("end_mid", "end_ru", "end_rl", "end_lu", "end_ll"), kind="skin", mask=END_WALL); P("end", ("end_strap", "end_strap_h"), kind="ribs", mask=END_BACK)
    for deg in range(30, 390, 60):
        P("end", ("end_ring", "end_lip"), R("z", deg), kind="ribs")
    P("end", ("end_rivet", "end_rivet_h", "end_rivet_back"), tex=1.6, lod_max=1); [P("end", ("door_frame",), T(0, HOLE_Y, -6.89) @ R("z", 90 * i)) for i in range(4)]; P("end", ("door_frame_rivet",), tex=1.6, lod_max=1)
    P("end", ("hinge_seat", "hinge_pin"), T(*HINGE), lod_max=1)
    leaf = T(*HINGE) @ R("y", -110)
    P("door", ("door_leaf", "door_grip"), leaf); P("door", ("hinge_arm", "door_wheel", "door_dog"), leaf, lod_max=1); P("door", ("door_rivet", "hinge_rivet"), leaf, tex=1.6, lod_max=1)


def pipes(P):
    for x, y, z in PIPES:
        joints = [-6.85] + [q + BAND for q in RINGS[1:] if q < z]; a = np.degrees(np.arctan2(y, x))
        for q, end_ in zip(joints, joints[1:]):
            P("pipes", ("pipe_run",), T(x, y, q) @ S(1, 1, (end_ - q) / 2.2))
        P("pipes", ("pipe_tip",), T(x, y, joints[-1]) @ S(1, 1, (z - joints[-1]) / 2.0)); P("pipes", ("pipe_end",), T(x, y, z - 0.30))
        for q in RINGS[1:]:
            if q < z:
                P("pipes", ("pipe_band",), T(x, y, q + BAND), lod_max=2); P("pipes", ("clip_strap", "clip_foot"), T(x, y, q - 0.07) @ R("z", a + 90), lod_max=1)
    for q in RINGS[1:]:
        for deg in (189.3, 199.6, 211.0) if q < 4 else (200.6, 211.0):
            P("pipes", ("clip_plate",), on_wall(deg, q - 0.07, 3.900), tex=1.4, lod_max=0)


def make():
    pl = []

    def P(piece, names, M=np.eye(4), kind="parts", **k):
        pl.extend(Place(n, (T(0, CY, 0) if piece != "walk" else np.eye(4)) @ M, piece, group="bld", atlas=kind, **k) for n in names)
    shell(P); end(P); pipes(P)
    P("walk", ("walk_side", "walk_end", "walk_leg")); P("walk", ("grate_long", "grate_cross"), lod_max=1); P("walk", ("grate_long_far", "grate_cross_far"), lod_min=2); P("walk", ("walk_bolt",), tex=1.4, lod_max=1)
    for a in (0, 180):
        P("cradle", ("cradle_pad", "cradle_web", "cradle_flange", "cradle_back", "cradle_foot"), R("y", a)); P("cradle", ("cradle_bolt",), R("y", a), tex=1.4, lod_max=1)
    layout = {f"shell_{i}": [np.eye(4)] for i in range(3)} | {"end": [np.eye(4)], "door": [np.eye(4)], "pipes": [np.eye(4)],
              "walk": [T(-1.7, 0.33, -1.2 + s * 2.125) for s in (-1, 1)], "cradle": [T(0, 0, z) for z in (0, 4.2, -4.2)]}
    up = T(0, CY, 0)
    sockets = {n: (None, up @ on_wall(np.degrees(a), z, 4.0)) for n, (a, z, r) in HOLES.items()}
    sockets |= {f"pipe_mouth_{i + 1}": (None, up @ T(x, y, z)) for i, (x, y, z) in enumerate(PIPES)} | {"hanger_1": (None, up @ T(0, 3.8, 0)), "door": (None, up @ T(0, -0.5, -6.9))}
    # 假铆钉的位置：里壁大铆钉两颗之间的正中，避开管子和窟窿
    spots = [(i, k) for i in (1, 2, 3, 4, 5) for k in (5, 9, 25)]
    sockets |= {f"rivet_gap_{n + 1}": (None, up @ on_wall((k + 0.5) * 360 / 28, RINGS[i] - 0.07, 3.913)) for n, (i, k) in enumerate(spots)}
    return Asset("boiler_belly", [], pl, layout=layout, sockets=sockets, rig_notes={"light_shafts": {n: {"radius_m": r} for n, (_, _, r) in HOLES.items()}},
                 cage=0.03, micro=0.05, lods=(0.27, 0.10, 0.04), lod_err=(0.030, 0.08, 0.18))


def measure(geo):
    q = np.concatenate([g[0] for g in geo]); r = np.hypot(q[:, 0], q[:, 1] - CY); near = q[(r > 3.9) & (r < 4.2)]
    return {"筒外径（含箍）": (r[(np.abs(q[:, 2]) < 6.5) & (q[:, 1] > CY)].max(), 4.20, 0.03), "敞口": (near[:, 2].max(), 7.08, 0.03), "尽头": (q[:, 2].min(), -7.06, 0.03), "走道离水": (q[(np.abs(q[:, 0] + 1.7) < 0.7) & (q[:, 1] > 0) & (q[:, 1] < 0.6) & (q[:, 2] > -3)][:, 1].max(), 0.35, 0.03)}


# 预览没有全局光照：筒里补一盏灯代替水面反上来的光，只为看形
LIGHT = dict(sun=(0.62, 0.50, -0.60), sun_col=(7, 7.2, 6.6), lamp=(16.6, 3.6, -26.4), lamp_col=(24, 21, 19), env=0.8, wet=0.2, exposure=1.3, bg=((0.62, 0.62, 0.58), (0.68, 0.68, 0.64)))
SHADOW = dict(shadow_r=9.5, shadow_at=(15.8, 2.6, -28))


def scene(k):
    return [(k.model("boiler_belly"), k.world("belly"))]


def compare(k):
    eye, at, fov = k.cam(3); r = k.ref("concept/03.jpg"); v = k.Viewer(r.shape[1], r.shape[0]); v.set(**LIGHT)
    k.save(k.ROOT / "review/boiler_belly_vs_ref.jpg", k.side(r, v.render([(m, m.geometry(0), X) for m, X in scene(k)], eye, at, fov=fov, ground=False, **SHADOW)))
