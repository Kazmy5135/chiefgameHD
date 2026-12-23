"""添煤的：没有头的方炉子，两条粗铸铁胳膊撑地，左手是方拳头，右手是铁锹。单位米，+Y 上，+Z 前，左侧是 +X。尺寸依据 DESIGN.md 1.4-7，骨架在 src/sculta/stoker/skeleton.json。"""
import numpy as np
from scipy.spatial.transform import Rotation

from assets import _soft
from assets._heavy import FRONT, SIDES, Skeleton, bundles, emboss, same_view
from pipeline.anim import smooth
from pipeline.assemble import Asset, Place
from pipeline.xf import R, S, T, bone_frame

BOX = T(0, 1.67, 0.06) @ R("x", 15)                              # 炉箱坐标：原点在箱子正中，前倾 15 度
HX, HY, HZ = 0.85, 0.725, 0.675                                  # 箱子半宽、半高、半深
VIEW = dict(at=(0, 1.35, 0.1), dist=11, h=1.9, fov=22, r=4)
FACE = {"+z": np.eye(4), "-z": R("y", 180), "+x": R("y", 90), "-x": R("y", -90), "+y": R("x", -90), "-y": R("x", 90)}      # 铆钉的 +Z 转到各个面朝外；铆钉脚本里 +Z 是轴，先乘 FRONT


def prepare(parts):
    """铸铁板面不平：高模按低频噪声起伏几毫米，光一扫才不像塑料盒子。"""
    def cast(amp, f):
        return lambda V, N: (amp * _soft.fbm(V * f, 3, 7) - amp * 1.6 * np.clip(_soft.fbm(V * f * 0.8 + 9.0, 2, 3) - 0.35, 0, 1), np.zeros(len(V)))
    for n, h, amp, f in (("box_shell", 0.035, 0.006, 3.2), ("dome", 0.018, 0.004, 5.0), ("upper", 0.02, 0.0035, 6.0), ("fore", 0.02, 0.0035, 6.0), ("elbow", 0.02, 0.003, 6.0), ("elbow_ball", 0.02, 0.003, 6.0), ("fist", 0.02, 0.006, 6.0), ("door_plate", 0.02, 0.003, 7.0), ("spade", 0.02, 0.004, 5.0), ("back_plate", 0.03, 0.005, 3.5)):
        q = _soft.sculpt(parts[n]["hi"][2], h, cast(amp, f)); parts[n]["hi"][2][:] = [(m, V, F, np.zeros((len(V), 2))) for m, V, F, _ in q]

    def meat(V, N):
        """肩甲下的肉：一束束竖着扎进胳膊的肌肉，粗细不一，被罩子压出横褶。"""
        a = np.arctan2(-V[:, 2], V[:, 0]); y = V[:, 1]; h, U = bundles(a / (2 * np.pi), y, 42, 3, 17.0); fold = np.sin(88 * y + 2.2 * np.sin(5 * a) + 3 * _soft.fbm(V * 9.0, 2, 4))
        d = 0.044 * h - 0.030 + 0.0075 * fold * h + 0.005 * _soft.fbm(np.stack([np.cos(a) * 30, np.sin(a) * 30, y * 7], 1), 3, 6)
        return d, np.clip(0.15 + 0.75 * h, 0, 1)
    parts["shoulder_flesh"]["hi"][2][:] = _soft.sculpt(parts["shoulder_flesh"]["hi"][2], 0.008, meat); emboss(parts["shoulder_flesh"], meat)


def make():
    sk = Skeleton("stoker", {}); pl = []; B = BOX @ FRONT; rng = np.random.default_rng(5)
    def add(part, M, bone, **k):
        k.setdefault("atlas", "body"); pl.append(Place(part, M, bone, **k))

    def riv(face, x, y, z, bone="chest", part="rivet"):
        add(part, BOX @ T(x, y, z) @ FACE[face] @ FRONT, bone, group="shell", lod_max=1)
    # ----- 炉箱 -----
    add("box_shell", B, "chest", group="shell", keep=lambda c, n: n[:, 1] > -2)
    for a in (1, -1):
        for b in (1, -1):
            add("edge_zt" if b > 0 else "edge_z", BOX @ S(a, b, 1) @ FRONT, "chest", group="shell"); add("edge_x", BOX @ S(1, a, b) @ S(1, 1, -1) @ FRONT, "chest", group="shell"); add("edge_yf" if b > 0 else "edge_y", BOX @ S(a, 1, b) @ FRONT, "chest", group="shell")
        add("corner", BOX @ S(a, 1, 1) @ FRONT, "chest", group="shell"); add("socket", BOX @ S(a, 1, 1) @ FRONT, "chest", group="shell")
        add("socket_side", BOX @ S(a, 1, 1) @ FRONT, "chest", group="shell")
        for t in np.radians((205, 230, 255, 285, 310, 335)):      # 肩窝口顶上那圈平铁的铆钉
            riv("+y", a * (1.06 + 0.420 * np.sin(t)), HY + 0.070, 0.045 + 0.420 * np.cos(t), part="rivet_m")
    e, o, v = 0.068, 0.060, 0.076                                       # 铆钉离棱多远；横着的、竖着的包边各多厚
    for a in (1, -1):
        for b in (1, -1):
            for u in np.linspace(-1, 1, 8):                       # 前后面的上下边、顶底面的前后边
                w = 0.64 if b > 0 else 0.76; riv("+z" if b > 0 else "-z", u * w, a * (HY - e), b * (HZ + o)); riv("+y" if a > 0 else "-y", u * w, a * (HY + o), b * (HZ - e))
            if b < 0:
                for u in np.linspace(-1, 1, 6)[1:-1]:             # 后面的竖边
                    riv("-z", a * (HX - e), u * 0.66, -(HZ + v))
            else:
                for u in np.linspace(-1, 1, 5):                   # 前面两条厚角铁：正面、侧面各一列，顶上一颗
                    riv("+z", a * 0.8375, u * 0.72, 0.800); riv("+x" if a > 0 else "-x", a * 0.935, u * 0.72, 0.688)
                riv("+y", a * 0.8375, 0.822, 0.690)
            for u in np.linspace(-1, 1, 7):                       # 侧面的竖边、横边，顶底面的侧边
                if b < 0:
                    riv("+x" if a > 0 else "-x", a * (HX + v), u * 0.62, -(HZ - e))
                if b < 0 or abs(u * 0.52 - 0.045) > 0.46:
                    riv("+x" if a > 0 else "-x", a * (HX + o), b * (HY - e), u * 0.52)
                if b < 0 or abs(u * 0.50 - 0.045) > 0.46:
                    riv("+y" if b > 0 else "-y", a * (HX - e), b * (HY + o), u * 0.50)
    bp = BOX @ T(0, 0.02, -HZ - 0.018) @ FRONT; add("back_plate", bp, "back_plate", group="back")
    for i in range(4):
        add("louvre", BOX @ T(0, 0.26 - 0.15 * i, -HZ - 0.034) @ R("y", 180) @ FRONT, "back_plate", group="back")
    for u in np.linspace(-1, 1, 6):
        for a in (1, -1):
            riv("-z", u * 0.585, 0.02 + a * 0.385, -HZ - 0.036, "back_plate", "rivet_s")
    for p in ("ash_pan", "ash_bar"):
        add(p, B, "chest", group="shell")
    add("ash_glow", B, "chest", group="glow", keep=lambda c, n: n[:, 1] < -0.5)
    # ----- 炉门 -----
    for p in ("door_frame", "latch_hook"):
        add(p, B, "chest", group="shell")
    for p in ("door_plate", "door_rim", "door_lip"):
        add(p, B, "door", group="door")
    for y in (0.085, -0.385):
        add("hinge", B @ np.linalg.inv(FRONT) @ T(0, y, 0) @ FRONT, "door", group="door"); add("hinge_seat", B @ np.linalg.inv(FRONT) @ T(0, y, 0) @ FRONT, "chest", group="shell"); riv("+z", -0.365, y, 0.797, "door", "rivet_s")
    add("latch_bar", BOX @ T(0, -0.15, 0.842) @ FRONT, "latch", group="latch", touch=0.7)
    for y in (0.015, -0.305):
        riv("+z", 0.590, y, 0.709)
    for i in range(7):                                             # 上下两排炉条：上排往下，下排往上，咬不拢
        x = -0.312 + 0.104 * i
        for g, y, f in (("grate_up", 0.108, -1), ("grate_low", -0.408, 1)):
            q = 0.96 + 0.07 * rng.random(); add(f"grate_bar_{rng.integers(1, 4)}", BOX @ T(x + (0.016 if f > 0 else -0.010) + 0.003 * rng.normal(), y, 0.768 + 0.003 * rng.normal()) @ R("z", 0.8 * rng.normal()) @ S(1 if rng.random() < 0.5 else -1, f * q, 1) @ FRONT, g, group="grate", variant=i % 3, tex=1.4)
    add("gum", BOX @ T(0, 0.152, 0.652) @ FRONT, "grate_up", atlas="flesh", group="maw", near=1.0); add("gum", BOX @ T(0, -0.462, 0.652) @ FRONT, "grate_low", atlas="flesh", group="maw", near=1.0)
    add("maw_wall", B, "chest", group="maw", keep=lambda c, n: ((c - BOX[:3, 3]) @ BOX[:3, 0] * (n @ BOX[:3, 0]) + ((c - BOX[:3, 3]) @ BOX[:3, 1] + 0.15) * (n @ BOX[:3, 1])) < 0.02); add("throat", B, "maw", atlas="flesh", group="maw", near=1.0, tex=0.7); add("core_back", B, "maw", group="glow", keep=lambda c, n: n[:, 2] > 0.5)
    add("coal", B, "chest", group="glow", keep=lambda c, n: n[:, 1] > -0.2)
    for x, z, q in ((-0.30, 0.44, 1.1), (-0.20, 0.50, 1.35), (-0.10, 0.43, 1.2), (0.0, 0.50, 1.4), (0.10, 0.42, 1.25), (0.20, 0.50, 1.35), (0.30, 0.44, 1.1)):
        add("flame", BOX @ T(x, -0.365, z) @ R("x", -15) @ R("y", 137 * x * 10) @ S(q, q * 1.05, q), "maw", group="flame", tex=0.5)
    add("fire_wall", BOX @ T(0, -0.42, 0.47) @ R("x", -6), "maw", group="flame", tex=0.5)
    for s, x in SIDES.items():
        m = T(*sk.at[f"eye_{s}"]) @ R("x", 15)
        add("eye_ring", m @ T(0, 0, 0.022) @ FRONT, "chest", group="eye", tex=1.4); add("eye_core", m @ FRONT, f"eye_{s}", group="glow"); add("eye_glass", m, "chest", group="eye", uv_r=0.08)
        add("eye_lid", T(*sk.at[f"lid_{s}"]) @ R("x", 15) @ T(0, 0, 0.022) @ FRONT, f"lid_{s}", group="lid", tex=1.4)
        # ----- 烟囱：竖直的，根部法兰贴着斜的箱顶 -----
        st = sk.M[f"stack_{s}"]; add("stack", st, f"stack_{s}", group="stack", lod_max=9); add("stack_foot", BOX @ T(x * 0.5, HY, -0.463) @ R("x", -7.5), "chest", group="shell")
        for k in range(6):
            t = np.radians(60 * k + 30); add("rivet_s", BOX @ T(x * 0.5, HY, -0.463) @ R("x", -7.5) @ T(0.194 * np.cos(t), 0.028, 0.194 * np.sin(t)), "chest", group="shell", lod_max=1)
        add("stack_lid", sk.M[f"cap_{s}"], f"cap_{s}", group="cap")
        # ----- 胳膊 -----
        up, fo = (sk.M[f"arm_{s}_{k}"] @ S(-x, 1, 1) for k in ("upper", "fore")); jt = sk.at[f"arm_{s}_upper"]; el = sk.at[f"arm_{s}_fore"]
        d = np.array([-x * 0.24, 0.94, 0.20]); dm = bone_frame(jt, jt + d, (0, 0, 1)); add("dome", dm @ S(-x, 1, 1), f"shoulder_{s}", group="dome")
        for k in range(15):
            t = 2 * np.pi * k / 15; add("rivet", dm @ R("y", np.degrees(t)) @ T(0.335, -0.010, 0) @ R("z", -90), f"shoulder_{s}", group="dome", lod_max=1)
        add("shoulder_flesh", up, f"arm_{s}_upper", atlas="flesh", group="shoulder", near=0.9); add("upper", up, f"arm_{s}_upper", group="arm"); add("upper_plate", up, f"arm_{s}_upper", group="arm")
        def dots(M, bone, r, az):                                  # 胳膊上的铆钉：(角度, 离关节多远)，-90 度是正前
            for a, z in az:
                add("rivet_m", M @ R("y", a) @ T(r, z, 0) @ R("z", -90), bone, group="arm", lod_max=1)
        dots(up, f"arm_{s}_upper", 0.264, [(a, z) for a in (-77, 84) for z in (0.240, 0.368, 0.496, 0.624)]); dots(up, f"arm_{s}_upper", 0.239, [(a, z) for a in (-98, -138, -180, 142, 104) for z in (0.248, 0.612)])
        y = (sk.M[f"arm_{s}_upper"][:3, 1] + sk.M[f"arm_{s}_fore"][:3, 1]); eb = bone_frame(el, el + y, (0, 0, 1)) @ S(-x, 1, 1)
        for p in ("elbow_ball", "elbow", "elbow_band", "elbow_pin"):
            add(p, eb, f"arm_{s}_fore", group="elbow")
        for p in ("fore", "fore_plate", "wrist"):
            add(p, fo, f"arm_{s}_fore", group="arm")
        dots(fo, f"arm_{s}_fore", 0.262, [(a, z) for a in (-75, 76) for z in (0.240, 0.390, 0.540, 0.690)]); dots(fo, f"arm_{s}_fore", 0.231, [(a, 0.250) for a in (-100, -145, 170, 115)]); dots(fo, f"arm_{s}_fore", 0.239, [(a, 0.880) for a in range(-108, 250, 30)])
        p0, p1 = sk.at[f"piston_{s}"], sk.to[f"piston_{s}"]
        def aim(M, y):                                             # 活塞端头朝胳膊轴线上那一点
            q = (M @ (0, y, 0, 1))[:3]; return bone_frame(p0, p1, q - (p0 if y < 0.5 and M is up else p1))
        pu, pf = aim(up, 0.31), aim(fo, 0.66); add("piston_cyl", pu, f"arm_{s}_upper", group="piston", tex=1.3); add("piston_ear", pu, f"arm_{s}_upper", group="piston", tex=1.2); add("piston_rod", sk.M[f"piston_{s}"], f"piston_{s}", group="piston", tex=1.3); add("piston_hook", pf, f"arm_{s}_fore", group="piston", tex=1.2)
        # ----- 腿 -----
        th, sh = (sk.M[f"leg_{s}_{k}"] @ S(-x, 1, 1) for k in ("thigh", "shin")); add("hip_cup", T(*sk.at[f"leg_{s}_thigh"]) @ T(0, 0.03, 0) @ R("z", 180), "body", group="hip"); add("thigh", th, f"leg_{s}_thigh", group="leg"); add("shin", sh, f"leg_{s}_shin", group="leg")
        add("shin_band", sh @ T(0, 0.235, 0) @ S(0.97, 1, 1), f"leg_{s}_shin", group="leg"); bt = sk.at[f"leg_{s}_boot"]; add("boot", T(bt[0], 0, bt[2] + 0.075) @ S(x * 1.12, 1, 1.08), f"leg_{s}_boot", group="boot", keep=lambda c, n: n[:, 1] > -0.9)
        for a in (-1, 1):
            for z in (-0.13, -0.02):
                add("rivet_s", T(bt[0] + a * 0.202, 0.105, bt[2] + 0.085 - z) @ R("z", -90 * a), f"leg_{s}_boot", group="boot", lod_max=0)
    add("pelvis", T(0, 0.93, -0.42) @ FRONT, "body", group="hip")
    # ----- 左拳、右锹 -----
    G = T(1.25, 0, 0.50) @ S(1.13, 1, 1.06) @ FRONT
    for p in ("fist", "fist_collar", "fist_heel", "thumb"):
        add(p, G, "knuckles", group="fist", touch=0.3)
    for f in (-1, 1):
        for y in (0.235, 0.395):
            for b, r_ in ((1, "+z"), (-1, "-z")):
                add("rivet", T(1.25 + f * 0.246, y, 0.50 + b * 0.286) @ FACE[r_] @ FRONT, "knuckles", group="fist", lod_max=1)
    for i in (-1, 0, 1):
        add("finger", T(1.25 + 0.208 * i, 0.132, 0.50 + 0.108) @ S(1.14, 1, 1) @ FRONT, "fingers", group="fist")
    W = T(-1.25, 0, 0.50) @ S(0.84, 1, 0.90) @ FRONT
    for p in ("spade_neck", "spade", "spade_back"):
        add(p, T(-1.24, 0, 0.50) @ FRONT if p == "spade_neck" else W, "blade_r", group="spade", touch=0.5 if p == "spade" else 0.0)
    for a in (-1, 1):
        for z in (-0.06, 0.06):
            add("rivet_s", T(-1.25 + a * 0.165, 0.036, 0.50 + z), "blade_r", group="spade", lod_max=1)
    sockets = {"mouth": ("chest", BOX @ T(0, -0.15, 0.80)), "ash": ("chest", BOX @ T(0, -0.82, 0)), "spade_tip": ("blade_r", T(-1.25, 0.02, 1.05)), "fist": ("knuckles", T(1.25, 0.15, 0.78))}
    for s, x in SIDES.items():
        sockets[f"steam_stack_{s}"] = (f"stack_{s}", T(x * 0.5, 3.13, -0.2)); sockets[f"piston_{s}"] = (f"arm_{s}_upper", T(*sk.at[f"piston_{s}"]))
        for limb in ("leg", "arm"):
            n = f"{limb}_{s}_foot"; sockets[f"{limb}_{s}_ground"] = (n, T(*sk.at[n]))
    notes = {"forward": "+Z", "up": "+Y", "units": "m", "rest": "双手撑地、炉门关着、窥孔盖合着、烟囱盖合着", "hot": "过热时发红的件全是 iron_hot：炉条、门内圈、炉膛壁、漏灰口、烟囱"}
    return Asset("stoker", sk.bones(), pl, prepare=prepare, sockets=sockets, rig_notes=notes, clips={"stoker_show": (6.0, 30, show(sk))}, cage=0.03, micro=0.016, lods=(0.42, 0.18, 0.07), lod_err=(0.006, 0.018, 0.05))


def concept_pose(sk):
    """设定图 08：窥孔盖转开、烟囱盖翻到背后。"""
    return sk.pose({f"lid_{s}": BOXROT @ R("z", 180) @ BOXROT.T for s in SIDES} | {f"cap_{s}": R("x", -175) for s in SIDES})


BOXROT = R("x", 15)


def show(sk):
    """演示用的 6 秒循环，不是正式动作：盖板转开、横闩抬、炉门开、炉条错动、活塞伸缩。"""
    rest = {b.name: b for b in sk.bones()}; local = {n: (np.linalg.inv(rest[b.parent].M) @ b.M if b.parent else b.M) for n, b in rest.items()}
    env = lambda t, a, b, c, d: float(smooth((t - a) / (b - a)) * (1 - smooth((t - c) / (d - c))))

    def fn(t):
        eye, bar, door, cap = env(t, 0.2, 0.6, 5.2, 5.7), env(t, 0.8, 1.2, 4.8, 5.1), env(t, 1.2, 2.0, 4.0, 4.7), env(t, 1.8, 2.1, 3.9, 4.3); chew = 0.038 * np.sin(2 * np.pi * 1.5 * t) * env(t, 0.5, 1.5, 4.5, 5.5)
        d = {"door": BOXROT @ R("y", -100 * door) @ BOXROT.T, "latch": BOXROT @ R("z", -52 * bar) @ BOXROT.T, "grate_up": T(chew, 0, 0), "grate_low": T(-chew, 0, 0), "fingers": R("x", -35 * env(t, 2.0, 2.4, 3.4, 4.0))}
        for s in SIDES:
            d |= {f"lid_{s}": BOXROT @ R("z", 178 * eye * (1 if s == "l" else -1)) @ BOXROT.T, f"cap_{s}": R("x", -55 * cap)}
        return {n: local[n] @ m for n, m in sk.pose(d).items()}
    return fn


def measure(geo):
    """检查用：名字 -> (量出来的, 设计值, 允许误差)，米。"""
    P = np.concatenate([g[0] for g in geo]); b = P[np.abs(P[:, 0]) < 0.28]                        # 中间这一条避开烟囱
    return {"高（不算烟囱）": (b[:, 1].max(), 2.5, 0.2), "总宽": (np.ptp(P[:, 0]), 3.2, 0.25), "脚底": (P[:, 1].min(), 0.0, 0.02)}


def compare(k):
    """和设定图 08 同机位并排。"""
    same_view(k, "stoker", "ref", 8, (1754, 461, 2652, 1433), (2.79, 3.785, 19), (-0.052, 1.54, 0.026), 4.32, concept_pose)
    for n, box in (("arm", (0.05, 0.25, 0.37, 0.95)), ("fist", (0.66, 0.25, 0.98, 0.95)), ("door", (0.30, 0.36, 0.72, 0.72))):
        same_view(k, "stoker", n, 8, (1754, 461, 2652, 1433), (2.79, 3.785, 19), (-0.052, 1.54, 0.026), 4.32, concept_pose, part=box, scale=2.4)
