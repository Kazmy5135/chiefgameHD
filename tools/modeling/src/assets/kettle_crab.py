"""伞背沸蟹：部件摆放、骨骼、软连接、动作。单位米，+Y 上，+Z 前，左侧是 +X。尺寸依据 DESIGN.md 1.4-1。"""
import numpy as np

from pipeline import mesh
from pipeline.anim import Loop, smooth, spring_loop
from pipeline.assemble import Asset, Bone, Place
from pipeline.xf import R, S, T, apply, bone_frame

from . import _cast as cast

RIM = 0.985                     # 壳沿平面离地；壳顶（不含提手）正好 1.75
HINGE = np.array([0, RIM + 0.06, -1.12])   # 掀壳的后沿铰点
LEN = dict(coxa=0.25, femur=0.75, tibia=0.75, tip=0.35)
ANKLE = np.cos(np.radians(58))      # 踝最多弯 60 度，留一点余量
# 步足：每侧前、中、后。方位角从正侧方往前为正
LEGS = {1: 34.0, 2: -6.0, 3: -46.0}
HIP_R, HIP_Y, FOOT_R = 0.50, 0.72, 1.93
SIDES = {"l": 1, "r": -1}
unit = lambda v: np.asarray(v, float) / np.linalg.norm(v)


VIEW = dict(at=(0, 0.92, 0), dist=8.6, h=2.6, fov=26, r=3.2)       # 审查图机位


def compare(k):
    r = k.ref("monster_kettle_crab.jpg"); m = k.model("kettle_crab"); v = k.Viewer(r.shape[1], r.shape[0])
    v.set(sun=(0.45, 0.8, 0.5), sun_col=(2.3, 2.15, 1.8), env=1.15, wet=0.45, exposure=1.35, bg=((0.30, 0.30, 0.25), (0.44, 0.42, 0.33)))
    k.save(k.ROOT / "review/kettle_crab_vs_ref.jpg", k.side(r, v.render([(m, m.geometry(0), R("y", 18))], (0.1, 1.55, 8.6), (0.08, 0.95, 0), fov=25)))


def measure(geo):
    """检查用：名字 -> (量出来的, 设计值, 允许误差)，米。"""
    s = np.concatenate([g[0] for g in geo if g[5]["name"].endswith("#shell") and "flesh" not in g[5]["name"]])
    return {"壳宽": (np.ptp(s[:, 0]), 2.60, 0.06), "站高（不含提手）": (s[np.hypot(s[:, 0], s[:, 2]) > 0.32][:, 1].max(), 1.75, 0.04)}


def check_clip(k):
    """检查用：腿以外的关节范围，和腿壳互穿。k.W 是每帧各节点的世界矩阵。"""
    eye = [k.angle(k.in_body(f"eye_{s}_stalk"), k.in_body(f"eye_{s}_stalk", rest=True)) for s in SIDES]; elbow = [k.angle(k.axis(f"claw_{s}_upper"), k.axis(f"claw_{s}_fore")) for s in SIDES]
    lift = np.degrees(np.arcsin(k.in_body("shell", 2)[:, 1]))
    k.within("钳肘、眼、掀壳", {"肘": (elbow, 0, 120), "眼": (eye, 0, 60), "掀壳": (lift, 0, 35)})
    if any(n.startswith("leg_") for n in k.moved):
        gap = 1e9; iv = k.W0[k.ix("shell")] @ np.linalg.inv(k.W[:, k.ix("shell")])                 # 换到壳的静止空间，和壳面高度比
        for bs in k.rig["ik_legs"].values():
            for b, L in ((bs[1], 0.75), (bs[2], 0.30)):
                for u in np.linspace(0, 1, 9):
                    p = np.einsum("tij,tj->ti", iv, k.W[:, k.ix(b)] @ np.array([0, u * L, 0, 1])); rad = np.hypot(p[:, 0], p[:, 2]); q = np.clip(rad, 0, 1.19) / 1.21
                    top = RIM + 0.055 + 0.675 * np.maximum(0, 1 - q ** 2.3) ** 0.72 + 0.055 * np.clip((rad - 1.12) / 0.18, 0, 1) ** 2
                    gap = min(gap, np.where(rad < 1.30, top - p[:, 1], np.hypot(rad - 1.30, np.maximum(0, np.abs(p[:, 1] - 1.09)))).min())
        k.report(gap > 0.09, f"{k.clip} 腿不穿壳", f"腿轴线离壳最近 {gap:.3f} 米，腿半厚约 0.10")


def leg_dir(side, az):
    a = np.radians(az)
    return np.array([SIDES[side] * np.cos(a), 0, np.sin(a)])


def leg_ik(hip, foot):
    """髋点和脚尖定了，解出四节的世界矩阵，股、胫两节解平面三角。
    尖节平时近乎竖直；脚收得越近、抬得越高，就越往里勾，膝盖才不会顶到壳沿。"""
    d = foot - hip; d[1] = 0; h = unit(d); up = np.array([0, 1.0, 0])
    a = hip + (h * 0.99 + up * 0.10) / np.hypot(0.99, 0.10) * LEN["coxa"]

    def solve(lean):
        k = foot + unit(up - h * lean) * LEN["tip"]; v = k - a; D = min(np.linalg.norm(v), LEN["femur"] + LEN["tibia"] - 1e-3); v = unit(v)
        ca = (LEN["femur"] ** 2 + D * D - LEN["tibia"] ** 2) / (2 * LEN["femur"] * D); ang = np.arccos(np.clip(ca, -1, 1))
        n = unit(up - v * (up @ v)); kn = a + (v * np.cos(ang) + n * np.sin(ang)) * LEN["femur"]
        return kn, k, unit(k - kn) @ unit(foot - k)

    lo, hi = max(-1.1, 0.14 + min(0.14, 2.1 * (np.linalg.norm(d) - 1.43)) - 4.5 * max(0.0, foot[1])), 0.28
    kn, k, c = solve(lo)
    if c < ANKLE:                       # 踝弯过了限位：在两头之间二分，退到刚好
        for _ in range(14):
            mid = (lo + hi) / 2; lo, hi = (lo, mid) if solve(mid)[2] >= ANKLE else (mid, hi)
        kn, k, c = solve(hi)
    return [bone_frame(hip, a, up), bone_frame(a, kn, up), bone_frame(kn, k, h), bone_frame(k, foot, h)]


def claw_chain(side, scale, sh=None, lift=0.0, reach=0.0):
    """肩、上臂、前臂、钳掌、活动指。钳子抬在身前，尖朝内下。"""
    s = SIDES[side]; p = np.array([s * 0.44, 0.70, 0.60]) if sh is None else sh
    du = unit([s * 0.74, 0.06 + lift, 0.36]); df = unit([s * 0.02, -0.10 + lift, 0.90]); dp = unit([-s * 0.62, -0.44 + lift, 0.40 + reach])
    e = p + du * 0.45 * scale; w = e + df * 0.50 * scale
    up = np.array([0, 1.0, 0]); zp = unit([s * 0.25, 0.42, 0.80])
    m = [bone_frame(p, e, up), bone_frame(e, w, unit([s * 0.3, 1, 0.1])), bone_frame(w, w + dp, zp)]
    hinge = T(0.098 * s * scale, 0.405 * scale, 0)
    return m + [m[2] @ hinge @ R("z", -s * 24)]


CLAW = {"l": 1.0, "r": 1.2}
TOOTH = (0.8, 1.35, 0.7, 1.15, 0.95, 0.75)      # 钳齿大小不一


def trim_face(parts):
    """半张脸在正中面裁齐，两半各多留 1 毫米，不露缝。"""
    for q in ("lo", "hi"):
        p = parts["face_half"][q]; m = p[3][:3, :3]; p[2][:] = [(mat, *mesh.clip(V, F, uv, m[0], -0.001 - p[3][0, 3])) for mat, V, F, uv in p[2]]


# 高模雕刻：部件 -> (再加密几次, 雕法)。背壳几块用同一套坐标和种子，磕痕跨过接缝是连着的
SHELL, CLAW_IRON = cast.iron(11, 0.020, 0.0090, 0.0034), cast.iron(23, 0.0100, 0.0055, 0.0026, 0.55)
CARVE = {**{f"shell_plate_{k}": (1, SHELL) for k in ("front", "left", "back", "right")}, "shell_crown": (2, SHELL), "shell_rim": (1, cast.iron(17, 0.006, 0.005, 0.0022, 0.6)), "handle_bar": (0, cast.iron(31, 0.0, 0.0025, 0.0015, 0.5)),
         "claw_palm": (2, CLAW_IRON), "claw_finger": (2, CLAW_IRON), "claw_fore": (2, CLAW_IRON), "leg_tip": (1, cast.iron(41, 0.003, 0.0022, 0.0014, 0.4)),
         "claw_upper": (1, cast.horn(51, 1.3)), "leg_femur": (1, cast.horn(53, 1.5)), "leg_tibia": (1, cast.horn(57, 1.5)), "body_bowl": (2, cast.horn(61, 1.5, 0)), "face_half": (1, cast.horn(61, 1.5, 0)), "eye_stalk": (0, cast.horn(67, 0.8, 0)),
         "mouth_brow": (1, cast.cracked(71, [[(0.075, 0.112), (0.058, 0.060), (0.078, 0.010), (0.062, -0.050), (0.070, -0.100)], [(0.058, 0.060), (-0.010, 0.035), (-0.055, 0.045)]])),
         "mouth_door": (1, cast.cracked(73, [[(0.125, -0.066), (0.136, -0.140), (0.118, -0.215), (0.134, -0.330)], [(0.118, -0.215), (0.060, -0.235)], [(-0.055, -0.030), (-0.030, -0.110), (-0.040, -0.185), (0.015, -0.290)]])),
         "mouth_chin": (1, cast.cracked(79, [[(0.085, -0.358), (0.100, -0.400), (0.082, -0.436)]], 0.007, 0.003)),
         "claw_cuff": (1, cast.flesh(81, 0.0045, 46.0)), "claw_shoulder": (1, cast.flesh(83, 0.004, 46.0)), "leg_gum": (1, cast.flesh(85, 0.005, 40.0)), "leg_cuff": (1, cast.flesh(87, 0.0025, 60.0)), "mouth_gum": (2, cast.flesh(89, 0.006, 22.0))}


def prepare(parts):
    trim_face(parts)
    for n, how in CARVE.items():
        parts[n]["hi"][2][:] = cast.carve(f"kettle_crab_{n}", parts[n]["hi"][2], *how)


# 躯干大碗的侧面：离壳沿平面多高 -> 半径。和 _surface.sculta 的 bowl 一致
BOWL = np.array([(-0.42, 0.62), (-0.31, 0.80), (-0.18, 0.95), (-0.04, 1.09), (0.05, 1.175)])


def leg_exit(femur):
    """股节从大碗里伸出来的地方，离股节根部多远。"""
    p = femur[:3, 3] + np.linspace(0, 0.5, 200)[:, None] * femur[:3, 1]
    out = np.hypot(p[:, 0], p[:, 2]) > np.interp(p[:, 1] - RIM, *BOWL.T)
    return 0.5 * np.argmax(out) / 199


def make():
    bones, pl = [], []
    B = lambda n, p, M: bones.append(Bone(n, p, M))
    body = T(0, RIM, 0)
    B("root", None, np.eye(4)); B("body", "root", body)
    B("shell", "body", T(*HINGE))
    # ----- 背壳 -----
    for n in ("shell_plate_front", "shell_plate_left", "shell_plate_back", "shell_plate_right", "shell_crown", "shell_rim", "handle_bar", "handle_foot", "shell_nozzle"):
        pl.append(Place(n, body, "shell", group="shell", uv="ring" if n == "shell_rim" else None, fastener=True if n == "shell_nozzle" else None))
    pl.append(Place("shell_strap", body, "shell", group="shell", lod_max=2))
    pl.append(Place("shell_bead", body, "shell", group="shell", lod_max=1, tex=0.7))
    for n in ("rivet_crown", "rivet_brim", "rivet_seam"):
        pl.append(Place(n, body, "shell", group="shell", lod_max=1, tex=1.6))
    pl.append(Place("fat_sac", body, "shell", group="shell", tex=0.5, lod_max=2))
    # ----- 躯干 -----
    pl.append(Place("body_bowl", body, "body", group="bowl", tex=0.7))       # 单独成组：脸贴在它外面，互相挡光会在接边留一圈黑
    pl.append(Place("eye_pit", body, "body", lod_max=1))
    for i in range(1, 6):
        B(f"belly_{i}", "body", body @ T(0, -0.5, 0.60 - 0.21 * i))
        pl.append(Place(f"belly_{i}", body, f"belly_{i}", tex=0.7))
    pl.append(Place("mouth_gum", body @ T(0, -0.29, 0.835) @ R("x", 24), "body", tex=0.8))
    for s, x in SIDES.items():
        m = body @ T(x * 0.215, -0.170, 0.985) @ R("y", x * 14) @ R("x", 26)
        flip = m @ S(-x, 1, 1)
        pl.append(Place("face_half", body @ S(x, 1, 1), "body", tex=1.2))
        B(f"mouth_{s}", "body", m)
        pl.append(Place("mouth_door", flip, f"mouth_{s}", tex=1.3)); pl.append(Place("mouth_brow", flip, "body", tex=1.3))
        pl.append(Place("mouth_chin", flip, "body", tex=1.2, lod_max=2))
        for j, (lx, lz, sw) in enumerate(((0.112, -0.050, 6), (0.030, -0.068, -8)), 1):      # 里外各一根，从上甲底下垂到活门前面
            mm = flip @ T(lx, lz, 0.062) @ R("z", 180 + sw) @ R("x", -4); mm[:3, 0] *= -x; mm[:3, 0] = np.cross(mm[:3, 1], mm[:3, 2])
            B(f"palp_{s}{j}", "body", mm); pl.append(Place("palp", mm, f"palp_{s}{j}", tex=1.3, lod_max=1))
        # 眼柄：静止时从眉弓下伸出来
        em = body @ T(x * 0.335, -0.075, 1.055) @ R("z", -x * 12) @ R("x", 20)
        eb = em @ T(0, 0.215, 0.028); B(f"eye_{s}_stalk", "body", em); B(f"eye_{s}_ball", f"eye_{s}_stalk", eb)
        pl.append(Place("eye_stalk", em, f"eye_{s}_stalk", tex=1.4)); pl.append(Place("eye_ball", eb, f"eye_{s}_ball", tex=2.0, uv_r=0.031))
        pl.append(Place("eye_lid", eb @ S(x, 1, 1), f"eye_{s}_stalk", tex=1.4))
    # ----- 排汽缝：壳沿底下一圈六条，从正前起、俯视逆时针；让开眼睛和腿根 -----
    for i, az in enumerate((52, 14, -26, -154, -194, -232)):
        a = np.radians(az); r = 1.172
        vm = body @ T(r * np.cos(a), 0.012, r * np.sin(a)) @ R("y", 90 - az) @ R("x", 24)
        B(f"vent_{i + 1}", "body", vm @ T(0, 0.028, 0.022))
        pl.append(Place("vent_slit", vm @ R("x", 90) @ T(0, 0, 0), "body", tex=1.2, lod_max=1)); pl.append(Place("vent_lid", vm @ T(0, 0.028, 0.022), f"vent_{i + 1}", tex=1.2, lod_max=1))
    # ----- 步足 -----
    for s in SIDES:
        for k, az in LEGS.items():
            d = leg_dir(s, az); hip = d * HIP_R + [0, HIP_Y, 0]; ms = leg_ik(hip, d * FOOT_R); par = "body"
            for (seg, ln), m in zip(LEN.items(), ms):
                n = f"leg_{s}{k}_{seg}"; B(n, par, m); pl.append(Place(f"leg_{seg}", m, n, group="coxa" if seg == "coxa" else "leg"))      # 髋节单独成组：下蹲时股节根部会露出来，不能是黑的
                if seg != "coxa":
                    # 软膜的轴取两节方向的中间，一半跟上节一半跟这节
                    pm = bones[[b.name for b in bones].index(par)].M; y = unit(pm[:3, 1] + m[:3, 1])
                    cm = bone_frame(m[:3, 3] - y * 0.0, m[:3, 3] + y, m[:3, 2])
                    pl.append(Place("leg_cuff", cm @ S({"femur": 1.12, "tibia": 1.24, "tip": 0.88}[seg]), par, blend=(n, -0.05, 0.05), group="leg", lod_max=2, uv="tube"))
                par = n
            out = leg_exit(ms[1]); pl.append(Place("leg_gum", ms[1] @ T(0, out, 0), "body", blend=(f"leg_{s}{k}_femur", 0.0, 0.09), group="leg", lod_max=2, uv="tube"))
            for y, z, q in ((0.30, 0.108, 1.0), (0.47, 0.112, 1.15), (0.62, 0.112, 0.9)):
                pl.append(Place("leg_spike", ms[1] @ T(0, y, z) @ R("x", 62) @ S(q), f"leg_{s}{k}_femur", group="leg", lod_max=0))
    # ----- 大钳 -----
    for s, x in SIDES.items():
        c = CLAW[s]; ms = claw_chain(s, c); par = "body"; mir = S(x * c, c, c)
        for seg, m in zip(("upper", "fore", "palm", "finger"), ms):
            n = f"claw_{s}_{seg}"; B(n, par, m); pl.append(Place(f"claw_{seg}", m @ mir, n, group="claw", tex=1.15))
            if seg in ("fore", "palm"):
                pm = bones[[b.name for b in bones].index(par)].M; y = unit(pm[:3, 1] + m[:3, 1])
                pl.append(Place("claw_cuff", bone_frame(m[:3, 3], m[:3, 3] + y, m[:3, 2]) @ S(c * (1.0 if seg == "fore" else 1.30)), par, blend=(n, -0.06, 0.06), group="claw", uv="tube"))
            if seg == "upper":
                pl.append(Place("claw_shoulder", m @ S(c), "body", blend=(n, -0.09, 0.06), group="claw", tex=0.7, uv="tube"))
            par = n
        palm, fin = ms[2] @ mir, ms[3] @ mir
        for i in range(6):          # 固定指内侧一排齿
            t = i / 5; y = 0.475 + 0.235 * t; xx = np.interp(y, [0.43, 0.49, 0.58, 0.67, 0.735], [0.030, -0.045, -0.068, -0.062, -0.044])
            pl.append(Place("claw_tooth", palm @ T(xx, y, 0) @ R("z", -78 + 18 * t) @ S(TOOTH[i] * (1.25 - 0.55 * t)), f"claw_{s}_palm", group="claw", lod_max=0))
        for i in range(6):
            t = i / 5; y = 0.10 + 0.29 * t; xx = np.interp(y, [0.05, 0.14, 0.24, 0.34, 0.41], [-0.076, -0.042, -0.022, -0.030, -0.054])
            pl.append(Place("claw_tooth", fin @ T(xx, y, 0) @ R("z", 80 + 14 * t) @ S(TOOTH[5 - i] * (1.2 - 0.55 * t)), f"claw_{s}_finger", group="claw", lod_max=0))
        for y, xx, z, q in ((0.33, 0.085, 0.150, 0.9), (0.14, -0.08, 0.130, 0.8)):
            pl.append(Place("claw_knob", palm @ T(xx, y, z) @ R("x", 80) @ S(q), f"claw_{s}_palm", group="claw", lod_max=0))
    # 两套贴图：甲、乙。背壳单独一套，近看才够细
    for q in pl:
        q.atlas = "shell" if q.bone == "shell" else "body"
    sockets = {"handle": ("shell", T(0, 1.93, 0)), "mouth": ("body", T(0, RIM - 0.3, 0.98)), "hurt_belly": ("body", T(0, 0.46, 0)), "fat": ("shell", T(0, RIM + 0.1, 0.72))}
    for i in range(6):
        sockets[f"steam_{i + 1}"] = (f"vent_{i + 1}", [b.M for b in bones if b.name == f"vent_{i + 1}"][0] @ T(0, -0.03, 0.03))
    for s in SIDES:
        for k in LEGS:
            m = [b.M for b in bones if b.name == f"leg_{s}{k}_tip"][0]; sockets[f"leg_{s}{k}_foot"] = (f"leg_{s}{k}_tip", m @ T(0, LEN["tip"], 0))
        m = [b.M for b in bones if b.name == f"claw_{s}_palm"][0]; sockets[f"claw_{s}_point"] = (f"claw_{s}_palm", m @ T(-SIDES[s] * 0.045 * CLAW[s], 0.76 * CLAW[s], 0))      # 两指合拢处
    rig = Rig(bones); notes = {
        "forward": "+Z", "up": "+Y", "units": "m", "bone_axes": "腿和钳：+Y 指向下一关节，+Z 背侧，+X 铰链轴；活动指绕自身 Z 开合；eye_*_stalk 的 +Y 是眼柄方向，eye_*_ball 的 +Z 是瞳孔朝向",
        "ik_legs": {f"leg_{s}{k}": [f"leg_{s}{k}_{g}" for g in LEN] for s in SIDES for k in LEGS},
        "limits_deg": {"leg_coxa": {"yaw": [-45, 45], "pitch": [-40, 40]}, "leg_tibia": {"x": [0, 110]}, "leg_tip": {"x": [0, 60]}, "shell": {"x": [-35, 0]},
                       "eye_stalk": {"xz": [-60, 60]}, "mouth": {"y": [0, 25]}, "vent": {"x": [-40, 0]}, "claw_upper": {"xz": [-70, 70]}, "claw_fore": {"x": [0, 120]}, "claw_finger": {"z": [-50, 0]}},
        "no_touch": [[[f"claw_{s}_{g}" for g in ("fore", "palm", "finger")], b, 0.015] for s in SIDES for b in (["body", "mouth_l", "mouth_r", "belly_1", "shell"], [f"leg_{s}1_{g}" for g in ("femur", "tibia", "tip")])]
        + [[["claw_l_fore", "claw_l_palm", "claw_l_finger"], ["claw_r_fore", "claw_r_palm", "claw_r_finger"], 0.015]],
        "springs": {"shell": {"freq": 3.4, "damp": 0.22, "input": "身体竖直加速度"}, "claw_*_upper": {"freq": 1.7, "damp": 0.45}, "belly_*": {"freq": 3.0, "damp": 0.3}},
        "squat": {"coxa_in_max_m": 0.45, "how": "六根 coxa 整体朝身体中轴平移，躯干和 coxa 没有焊连"},
        "walk": {"axis": "+X", "speed_mps": WALK["stride"] / WALK["dur"] / WALK["duty"], "in_place": True}, "layers": {"crab_idle_b": "和 crab_idle 同时放，只含眼、活动指、口门，两段长度不同，叠出来不重样"}}
    return Asset("kettle_crab", bones, pl, prepare=prepare, sockets=sockets, rig_notes=notes, clips={"crab_idle": (IDLE, 30, rig.idle()), "crab_idle_b": (IDLE_B, 30, rig.idle_b()), "crab_walk": (WALK["dur"], 30, rig.walk())})


# ===== 动作 =====
IDLE, IDLE_B = 3.7, 5.3
# 横着走，朝 +X（它的左边）。inset：落脚范围往身子底下收多少；rise：走起来身子抬高多少
WALK = dict(dur=1.1, stride=0.79, duty=0.52, lift=0.12, rise=0.10, inset={1: 0.03, 2: 0.0, 3: 0.03})
# 横走时手臂往前让开几度（上臂、前臂往回补），前腿收回来才不会扫到钳子
CLEAR = {"l": (9, 8), "r": (16, 13)}
# 两组三角步错开半圈，组内前进侧先落、另一侧后跟，免得三条腿齐刷刷
PHASE = {("l", 1): 0.00, ("l", 3): 0.035, ("r", 2): 0.085, ("l", 2): 0.50, ("r", 1): 0.545, ("r", 3): 0.585}


def tap(t, a, b):
    """0→1→0：a 秒起、b 秒落。"""
    u = (t - a) / (b - a); return float(np.sin(np.pi * smooth(u))) if 0 < u < 1 else 0.0


class Rig:
    """给一帧的身体位姿、落脚点和各处小角度，解出所有骨骼的局部矩阵。引擎里的程序化步态照这个来就行。"""

    def __init__(self, bones):
        self.M = {b.name: b.M for b in bones}; self.par = {b.name: b.parent for b in bones}
        self.rest = {b.name: np.linalg.inv(self.M[b.parent]) @ b.M if b.parent else b.M for b in bones}
        self.foot = {(s, k): leg_dir(s, az) * FOOT_R for s in SIDES for k, az in LEGS.items()}

    def pose(self, body, feet, local):
        """body：身体相对静止姿势的变换（绕身体中心）；feet：每只脚的世界坐标；local：骨骼名 -> 乘在静止局部矩阵右边的变换。"""
        out = {n: self.rest[n] @ m for n, m in local.items()}; W = self.M["body"] @ body; out["body"] = W
        for (s, k), f in feet.items():
            hip = apply(W @ np.linalg.inv(self.M["body"]), self.M[f"leg_{s}{k}_coxa"][:3, 3]); p = W
            for seg, m in zip(LEN, leg_ik(hip, f.copy())):
                out[f"leg_{s}{k}_{seg}"] = np.linalg.inv(p) @ m; p = m
        return out

    def small(self, t, dur, chew=5):
        """一直在动的小零件：小颚搓动、竖板翕张、排汽盖颤。都用整数圈，保证循环。"""
        w = 2 * np.pi * t / dur; o = {}
        for s, x in SIDES.items():
            for j in (1, 2):
                a = chew * w + j * 1.9 + (0.8 if s == "l" else 0)
                o[f"palp_{s}{j}"] = R("x", 11 * np.sin(a)) @ R("z", 8 * np.sin(a + 1.1))
            o[f"mouth_{s}"] = R("y", x * max(0.0, 4 * np.sin(w * 2 + (0.5 if s == "l" else 0)) + 1.5))
        for i in range(6):
            o[f"vent_{i + 1}"] = R("x", -9 - 7 * np.sin(w * (2 + i % 3) + i * 1.3))
        return o

    def idle(self):
        n = 111; dt = IDLE / n; T_ = np.arange(n) * dt; w = 2 * np.pi / IDLE
        # 吸得慢、呼得快；躯干中心画一个直径 0.06 的扁圈
        breath = lambda t: np.sin(w * t + 0.55 * np.sin(w * t)); br = breath(T_); sway = np.sin(w * T_ + 0.4)
        loop = lambda a, f, d: Loop(spring_loop(a, dt, f, d), IDLE)
        shell = loop(-1.1 * np.maximum(0, br), 1.4, 0.35); arm = loop(br, 0.9, 0.4); arm2 = loop(sway, 0.8, 0.4); belly = loop(br, 1.6, 0.3)

        def fn(t):
            t = t % IDLE; b = breath(t); s = np.sin(w * t + 0.4); c = np.cos(w * t + 0.4); lean = tap(t, 2.15, 2.65)
            body = T(0.030 * s - 0.02 * lean, 0.014 * b - 0.002, 0.030 * c) @ R("z", -0.9 * s + 0.8 * lean) @ R("x", 0.9 * c + 0.5 * b) @ R("y", 1.1 * np.sin(w * t - 0.5))
            feet = {k: v.copy() for k, v in self.foot.items()}
            h = tap(t, 2.2, 2.52); feet[("l", 1)] += [0.05 * h, 0.16 * h, 0.04 * h]; feet[("l", 1)] += [0, 0.06 * tap(t, 2.58, 2.78), 0]     # 挪一下脚，又点了一下
            o = {k: v for k, v in self.small(t, IDLE, 8).items() if not k.startswith("mouth_")}; o["shell"] = R("x", min(0.0, shell(t) - 0.4))
            for i in range(1, 6):
                o[f"belly_{i}"] = T(0, 0.012 * belly(t - 0.06 * i), 0.006 * belly(t - 0.06 * i))
            for sd in SIDES:
                ph = 0.0 if sd == "r" else 0.45; q = lambda d: arm(t - ph * 0.5 - d); q2 = arm2(t - ph)
                o[f"claw_{sd}_upper"] = R("x", 2.6 * q(0)) @ R("z", 2.2 * q2); o[f"claw_{sd}_fore"] = R("x", 3.2 * q(0.07)) @ R("z", 1.5 * arm2(t - ph - 0.06)); o[f"claw_{sd}_palm"] = R("x", 3.0 * q(0.15)) @ R("y", 3.0 * arm2(t - ph - 0.14))
            return self.pose(body, feet, o)
        return fn

    def idle_b(self):
        """叠在 crab_idle 上的一层：两只眼一先一后地转，钳指空咬，口门翕张。"""
        look = [(0.4, -14, 4), (1.5, 10, 4), (2.6, 16, -9), (4.3, -6, 6)]; w = 2 * np.pi / IDLE_B

        def eye(t, k):
            v = look[-1][k]
            for key in look:
                v += (key[k] - v) * smooth((t - key[0]) / 0.09)
            return v

        def fn(t):
            t = t % IDLE_B; o = {}
            for sd, x in SIDES.items():
                snap = tap(t, 1.05, 1.32) + tap(t, 1.36, 1.56) * 0.7 if sd == "r" else tap(t, 3.45, 3.8) * 0.8
                late = 0.3 if sd == "r" else 0.0; q = 1.0 if sd == "l" else 0.8                     # 右眼晚 0.3 秒
                o[f"eye_{sd}_stalk"] = R("z", -q * eye(max(t - late, 0), 1)) @ R("x", eye(max(t - late, 0), 2)); o[f"claw_{sd}_finger"] = R("z", -x * (22 * snap + 3 * np.sin(w * t + x)))
                o[f"mouth_{sd}"] = R("y", x * max(0.0, 4 * np.sin(w * 3 * t + (0.5 if sd == "l" else 0)) + 1.5))
            return {n: self.rest[n] @ m for n, m in o.items()}
        return fn

    def walk(self):
        D = WALK["dur"]; n = 132; dt = D / n; ph = np.arange(n) / n; duty = WALK["duty"]
        land = np.zeros(n); roll = np.zeros(n); pitch = np.zeros(n)
        for (s, k), p in PHASE.items():     # 每次落脚给身体一记冲量：先沉、朝那一侧歪，再弹回来
            i = int(round((p % 1) * n)) % n; land[i] -= 0.135; roll[i] += SIDES[s] * -7.0; pitch[i] += {1: 6.0, 2: 0.0, 3: -6.0}[k]
        load = np.array([sum(((q - p) % 1) < duty for p in PHASE.values()) for q in ph]) / 6.0
        y = spring_loop((load - load.mean()) * 0.05 - 0.030, dt, 2.1, 0.32, land); rz = spring_loop(np.full(n, -1.6), dt, 1.7, 0.35, roll); rx = spring_loop(np.full(n, 1.0), dt, 1.9, 0.35, pitch)
        sx = 0.030 * np.sin(4 * np.pi * ph - 0.7); ry = 2.4 * np.sin(2 * np.pi * ph + 0.5)
        acc = np.gradient(np.gradient(np.concatenate([y] * 3), dt), dt)[n:2 * n]
        # 壳是块死沉的铁：身体往下掉它跟不上，落地又扣回来；只能张不能陷
        shell = spring_loop(0.6 + 0.10 * np.maximum(0, -acc), dt, 3.4, 0.22, floor=0.0); rz *= 2.6 / np.abs(rz - rz.mean()).max(); rz -= rz.mean(); L_ = lambda a: Loop(a, D)
        lag = lambda a, f, d: L_(spring_loop(a, dt, f, d) - a)
        Y, RZ, RX, SX, RY, SH = map(L_, (y, rz, rx, sx, ry, shell)); ly, lz, lx, lt = lag(y, 1.7, 0.45), lag(rz, 1.5, 0.45), lag(rx, 1.5, 0.45), lag(ry, 1.3, 0.5); by = lag(y, 3.0, 0.3)

        def foot(q):
            st = WALK["stride"]
            if q < duty:                    # 踩住：相对身体匀速往后退
                return st * (0.5 - q / duty), 0.0, 0.0
            # 摆动：两头的速度都接上踩住时往后退的速度，抬脚不拖、落脚是直着扎下去的
            u = (q - duty) / (1 - duty); v = -(1 - duty) / duty * np.array([0.5, 1.0]); u2, u3 = u * u, u ** 3
            x = -0.5 * (2 * u3 - 3 * u2 + 1) + v[0] * (u3 - 2 * u2 + u) + 0.5 * (3 * u2 - 2 * u3) + v[1] * (u3 - u2)
            return st * x, WALK["lift"] * np.sin(np.pi * u ** 0.85) ** 1.1, np.sin(np.pi * u)

        def fn(t):
            q = t / D; body = T(SX(t), Y(t) + WALK["rise"], 0.012 * np.sin(2 * np.pi * q + 1.0)) @ R("z", RZ(t)) @ R("x", RX(t)) @ R("y", RY(t)); feet = {}
            for (s, k), p in PHASE.items():
                dx, up, sw = foot((q - p) % 1); f = self.foot[(s, k)] + [dx - SIDES[s] * WALK["inset"][k], up * (1.0 if k != 2 else 0.88), 0]
                feet[(s, k)] = f + leg_dir(s, LEGS[k]) * 0.11 * sw * sw                  # 抬起时往外划一点，膝盖绕开壳沿
            o = self.small(t, D, 3); o["shell"] = R("x", -SH(t)) @ R("z", 4.0 / 2.6 * RZ(t - 0.12) - RZ(t))          # 壳自己晃 4 度，比躯干晚 0.12 秒
            for i in range(1, 6):
                o[f"belly_{i}"] = T(0, 0.5 * by(t - 0.03 * i), 0)
            for sd, x in SIDES.items():
                d = 0.05 if sd == "r" else 0.0; g = 0.8 if sd == "r" else 1.0            # 右钳重，慢半拍、幅度小
                o[f"claw_{sd}_upper"] = R("x", g * (-60 * ly(t - d) + 1.2 * lx(t - d))) @ R("z", g * (1.3 * lz(t - d) + 1.0 * lt(t - d)) - x * CLEAR[sd][0])
                o[f"claw_{sd}_fore"] = R("x", g * (-75 * ly(t - d - 0.05) + 0.9 * lx(t - d - 0.05))) @ R("z", g * 1.0 * lz(t - d - 0.06) + x * CLEAR[sd][1]); o[f"claw_{sd}_palm"] = R("x", g * -90 * ly(t - d - 0.10)) @ R("y", g * 1.6 * lz(t - d - 0.12))
                o[f"claw_{sd}_finger"] = R("z", x * -1 * (4 + abs(70 * ly(t - d - 0.14))))
                # 身体晃，眼睛不晃：抵消掉身体的转动
                o[f"eye_{sd}_stalk"] = R("z", -0.8 * RZ(t)) @ R("x", -0.8 * RX(t)) @ R("y", -0.8 * RY(t))
            return self.pose(body, feet, o)
        return fn
