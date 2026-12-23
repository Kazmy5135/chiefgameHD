"""巴尔托的骨架：关节、挂点、握姿。身体（barto.py）和头（barto_head.py）共用这一份，引擎按骨名把两个模型套到同一套姿势上。
单位米，+Y 上，+Z 前，左侧是 +X。静止姿势：两臂张开 45 度的 A 字，胳膊和手指全是直的，掌心朝身体，拇指朝前。

骨骼本地轴：+Y 指向下一节，+Z 是伸侧（胳膊肘的后面、手背、大腿前面、脚背），+X 是铰链。所以肘、膝、手指弯曲都是绕本地 +X 转负角，左右同号。
躯干、脖子、头的本地轴和世界一致：绕 +X 转正角是往前弯。"""
import numpy as np

from pipeline.assemble import Bone
from pipeline.xf import R, T, bone_frame, quat

SIDES = {"l": 1, "r": -1}
SPINE = [("pelvis", "root", (0, 0.98, 0)), ("spine_1", "pelvis", (0, 1.10, -0.005)), ("spine_2", "spine_1", (0, 1.24, -0.01)), ("chest", "spine_2", (0, 1.38, -0.02)),
         ("neck", "chest", (0, 1.60, -0.02)), ("head", "neck", (0, 1.70, 0.005))]
VEST = {"vest_front_l": (0.09, 1.07, 0.15), "vest_front_r": (-0.09, 1.07, 0.15), "vest_side_l": (0.215, 1.07, 0), "vest_side_r": (-0.215, 1.07, 0), "vest_back": (0, 1.07, -0.15)}
CLAV, SHOULDER, ELBOW, WRIST = (np.array(p) for p in ((0.06, 1.55, 0.02), (0.250, 1.525, -0.015), (0.478, 1.297, -0.030), (0.675, 1.100, 0.0)))
ARM = np.array([1, -1, 0]) / np.sqrt(2); TWIST = (ELBOW + WRIST) / 2
HIP, KNEE, ANKLE, BALL, TOE = (np.array(p) for p in ((0.115, 0.93, 0.0), (0.125, 0.52, 0.015), (0.130, 0.12, -0.035), (0.138, 0.035, 0.115), (0.144, 0.035, 0.225)))
# 手：手骨本地坐标，拇指在 +X（右手镜像）。根 (x, y, z)、三节长、半径
KNUCKLE, PHALANX = (0.0, 0.105, 0.0), (0.050, 0.032, 0.027)        # 四指的公共关节线
FINGER = {"index": ((0.0475, 0.105, 0.0), (0.050, 0.032, 0.028), 0.0162), "middle": ((0.0160, 0.108, 0.002), (0.052, 0.033, 0.029), 0.0168),
          "ring": ((-0.0165, 0.106, 0.001), (0.050, 0.032, 0.028), 0.0162), "pinky": ((-0.0475, 0.101, 0.001), (0.044, 0.028, 0.025), 0.0148)}      # 手很大：四指并排宽 0.127
THUMB = ((0.036, 0.030, -0.014), (0.072, 0.066, -0.028), (0.090, 0.104, -0.036), (0.099, 0.136, -0.040)); THUMB_R = 0.0185
GRIP_R = 0.022                                                    # 握把半径
GRIP = np.array([0.0, 0.078, -(0.0260 + GRIP_R)])                 # 握把轴线过这点，沿手骨的 X


def hand_frame(s):
    x = SIDES[s]; m = np.array([x, 1, 1]); return bone_frame(WRIST * m, (WRIST + ARM) * m, (x, 1, 0))


def bones():
    out = [Bone("root", None, np.eye(4))]; B = lambda n, p, M: out.append(Bone(n, p, M))
    for n, p, at in SPINE:
        B(n, p, T(*at))
    for n, at in VEST.items():
        B(n, "pelvis", T(*at))
    for s, x in SIDES.items():
        m = np.array([x, 1, 1]); sh, el, wr = SHOULDER * m, ELBOW * m, WRIST * m; back = (0, 0, -1); fore = bone_frame(el, wr, back)
        B(f"clavicle_{s}", "chest", bone_frame(CLAV * m, sh, (0, 1, 0)))
        B(f"arm_{s}_upper", f"clavicle_{s}", bone_frame(sh, el, back)); B(f"arm_{s}_fore", f"arm_{s}_upper", fore)
        tw = fore.copy(); tw[:3, 3] = TWIST * m; B(f"arm_{s}_twist", f"arm_{s}_fore", tw)
        h = hand_frame(s); B(f"arm_{s}_hand", f"arm_{s}_fore", h); y = KNUCKLE[1]; par = f"arm_{s}_hand"
        for k in range(3):                                         # 四根手指一起弯，关节在一条横线上
            B(f"fingers_{s}_{k + 1}", par, h @ T(0, y, KNUCKLE[2])); par = f"fingers_{s}_{k + 1}"; y += PHALANX[k]
        p = [(h @ (q[0] * x, q[1], q[2], 1))[:3] for q in THUMB]; par = f"arm_{s}_hand"; dors = h[:3, :3] @ np.array([0.75 * x, -0.45, 0.55])
        for k in range(3):
            B(f"thumb_{s}_{k + 1}", par, bone_frame(p[k], p[k + 1], dors)); par = f"thumb_{s}_{k + 1}"
        front = (0, 0, 1)
        B(f"leg_{s}_thigh", "pelvis", bone_frame(HIP * m, KNEE * m, front)); B(f"leg_{s}_shin", f"leg_{s}_thigh", bone_frame(KNEE * m, ANKLE * m, front))
        B(f"leg_{s}_boot", f"leg_{s}_shin", bone_frame(ANKLE * m, BALL * m, (0, 1, 0))); B(f"leg_{s}_toe", f"leg_{s}_boot", bone_frame(BALL * m, TOE * m, (0, 1, 0)))
        B(f"pouch_{s}", "pelvis", T(x * 0.225, 1.02, 0.07))
    return out


def sockets():
    """握持点 grip_*：原点在握把轴线上、掌心正对处，+Y 沿握把从虎口那头出去（锤头、钩身那边），+Z 朝指节外、也就是打出去的方向。"""
    out = {}
    for s, x in SIDES.items():
        m = np.eye(4); m[:3, 1] = (x, 0, 0); m[:3, 2] = (0, 1, 0); m[:3, 0] = np.cross(m[:3, 1], m[:3, 2]); m[:3, 3] = GRIP
        out[f"grip_{s}"] = (f"arm_{s}_hand", hand_frame(s) @ m)
        out[f"sole_{s}"] = (f"leg_{s}_boot", T(x * ANKLE[0], 0, ANKLE[2])); out[f"ball_{s}"] = (f"leg_{s}_toe", T(x * BALL[0], 0, BALL[2]))
    out["carry"] = ("chest", T(-0.185, 1.665, -0.02))              # 右肩顶面，朝向同模型轴
    out["stow_hammer"] = ("chest", bone_frame((0.02, 1.36, -0.235), (-0.35, 1.73, -0.235), (0, 0, -1)))              # 背锤：+Y 朝锤头（右肩上方），+Z 朝背后
    out["stow_hook"] = ("pelvis", bone_frame((0.225, 0.985, -0.10), (0.225, 0.0, -0.10), (0.6, 0, -0.8)))            # 左胯后，腰带上的铁环：+Y 朝下，+Z 朝外
    out["back_box"] = ("pelvis", T(0, 1.01, -0.185) @ R("y", 180))               # 冷链箱背板中心贴这里，+Z 朝背后
    return out


def grip():
    """握住 GRIP_R 的圆把：骨名（不带侧）-> 相对静止姿势的本地旋转。手指每节贴着握把的切线走；拇指压在食指和中指前面。"""
    out = {}
    p, a, c, d = np.array(KNUCKLE[1:]), 0.0, GRIP[1:], GRIP_R + 0.0160
    for k in range(3):
        v = c - p; ph = np.degrees(np.arctan2(-v[1], v[0])) % 360; t = float(np.clip(ph - np.degrees(np.arcsin(min(1, d / np.linalg.norm(v)))), a, a + 95))
        out[f"fingers_{k + 1}"] = R("x", -(t - a)); a = t; p = p + PHALANX[k] * np.array([np.cos(np.radians(a)), -np.sin(np.radians(a))])
    # 拇指从握把外侧绕过来，压在食指和中指末节上。角度是按手指粗细解出来的
    out |= {"thumb_1": R("x", -12.6) @ R("z", -53.2) @ R("y", 19.5), "thumb_2": R("x", -48.8), "thumb_3": R("x", -22.8)}
    return out


def mirror(m):
    """左手的本地旋转换到右手：绕 X 同号，绕 Y、Z 反号。"""
    F = np.diag([-1.0, 1, 1, 1]); return F @ m @ F


def pose(delta):
    """{骨名: 相对静止的本地旋转} -> {骨名: 相对父骨的矩阵}，给动作片段和预览用。"""
    M = {b.name: b for b in bones()}; loc = {n: (np.linalg.inv(M[b.parent].M) @ b.M if b.parent else b.M) for n, b in M.items()}
    return {n: loc[n] @ d for n, d in delta.items()}


def gripped(sides="lr"):
    g = grip(); return {(f"{n[:-2]}_{s}_{n[-1]}"): (m if s == "l" else mirror(m)) for s in sides for n, m in g.items()}


def notes():
    g = gripped()
    return {"forward": "+Z", "up": "+Y", "units": "m", "rest": "两臂张开 45 度，胳膊手指伸直，掌心朝身体",
            "axes": "+Y 指向下一节，+X 是铰链；肘、膝、手指弯曲绕 +X 转负角；躯干和头与世界同向，往前弯是正角",
            "grip_radius": GRIP_R, "grips": {n: [round(float(v), 5) for v in quat(m)] for n, m in g.items()},
            "twist": {f"arm_{s}_twist": {"from": f"arm_{s}_hand", "amount": 0.5} for s in SIDES},
            "ik": {f"{l}_{s}": c for s in SIDES for l, c in (("arm", [f"arm_{s}_upper", f"arm_{s}_fore", f"arm_{s}_hand"]), ("leg", [f"leg_{s}_thigh", f"leg_{s}_shin", f"leg_{s}_boot"]))}}
