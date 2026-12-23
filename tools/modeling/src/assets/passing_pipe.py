"""过路管：部件摆放、骨骼。单位米，+Y 上，+Z 是 front 那头。静止姿态拉直、站在地上，两头完全对称。
尺寸依据 DESIGN.md 1.4-4 和效果图 07，关节位置和动画会话的 blockout.json 对成一份。"""
import numpy as np

from pipeline.assemble import Asset, Bone, Place
from ._concept07 import at, side_by_side, sunk
from pipeline.xf import R, S, T, apply, bone_frame

PITCH, H = 0.27, 0.21            # 每节多长、轴心离地
ENDS = {"front": 1, "back": -1}
SIDES = {"l": 1, "r": -1}
LEG = [(0.118, 0.210), (0.205, 0.225), (0.235, 0.0)]        # 腿根、膝、脚尖：离正中多远、离地多高
SPIN = {-5: 90, -4: 210, -3: 330, -2: 60, -1: 180, 0: 300, 1: 30, 2: 150, 3: 270, 4: 45, 5: 120}      # 每节铜管转个角度，磕痕不排队
VIEW = dict(at=(0, 0.25, 0), dist=6.2, h=1.4, fov=26, r=1.8)
name = lambda k: "middle" if k == 0 else f"{'front' if k > 0 else 'back'}_{abs(k):02d}"


def gum_skin(a, b, g, z0):
    """节间肉圈跟着两边的节走，过渡放宽到法兰里面，弯到 55 度外侧还拉得匀。
    g 是鼓胀的骨头，静止时和 a 重合，只在正中占一半权重：它放大到 1.35，肉圈鼓出 17%。"""
    def fn(p):
        z = p[:, 2] - z0; t = np.clip(z / 0.066 + 0.5, 0, 1); t = t * t * (3 - 2 * t); f = np.minimum(np.clip((0.028 - np.abs(z)) / 0.018, 0, 1) * 0.5, 1 - t); return [a, b, g], np.stack([1 - t - f, t, f], 1)
    return fn


def outside(r):
    return lambda p, n: np.hypot(p[:, 0], p[:, 1] - H) > r


def splay(s, i, u, w):
    """一条腿摆到指定方向：上节朝 u、下节朝 w（这一节管子自己的朝向：x 左、y 背、z 头）。返回预览要的骨骼覆盖。"""
    x = SIDES[s]; p = [np.array([x * r, y, 0]) for r, y in LEG]; a, b = bone_frame(p[0], p[1], (0, 1, 0)), bone_frame(p[1], p[2], (x, 0, 0)); o, u, w = np.zeros(3), np.array(u, float), np.array(w, float)
    ta, tb = bone_frame(o, u, -w), bone_frame(o, w, u); a[:3, 3] = b[:3, 3] = 0; up = a.T @ ta
    return {f"leg_{s}{i}_upper": up, f"leg_{s}{i}_lower": (a.T @ b).T @ ta.T @ tb}


def compare(k):
    m = k.model("passing_pipe"); box = (1790, 860, 2620, 1300); twist = [0, 12, 28, 46, 60, 60]          # 抬起来的那段一节节拧过去，前两对腿就张在画面左右
    o = {f"front_{i:02d}": R("z", twist[i - 1]) @ R("y", b) @ R("x", -a) @ R("z", -twist[i]) for i, a, b in ((1, 12, 0), (2, 24, 0), (3, 26, 0), (4, 18, -8), (5, 2, -26))} | {n: M for s, x in SIDES.items() for i in (1, 2) for n, M in splay(s, i, (0.92 * x, 0.0, 0.40), (0.62 * x, 0.0, -0.78)).items()}
    o |= {f"back_{i:02d}": R("y", a) for i, a in ((1, 8), (2, -14), (3, -16), (4, 14), (5, 10))} | {f"{e}_petal_{i}": R("x", 115) for e in ENDS for i in range(1, 7)} | {f"gum_{i:02d}": S(1.35) for i in (3, 5)}
    side_by_side(k, "passing_pipe", box, [(m, m.geometry(0, override=o), at(box, 2215, 1240) @ R("y", 66))], tilt=11.0)


LOW, FLAT = 0.160, [(0.118, 0.160), (0.1767, 0.226), (0.1970, 0.0)]      # 装管子：身子压低到法兰快贴墙，腿夹在两侧像管卡


def disguise():
    """装管子：拉直贴墙。返回 骨骼 -> 相对父骨骼的矩阵。"""
    out = {"middle": T(0, LOW, 0)}
    for sd, x in SIDES.items():
        p = [np.array([x * r, y - LOW, 0]) for r, y in FLAT]; a, b = bone_frame(p[0], p[1], (0, 1, 0)), bone_frame(p[1], p[2], (x, 0, 0))
        for i in range(1, 10):                                       # 前后各节的骨头长在关节上，腿在节的正中，差半节
            out[f"leg_{sd}{i}_upper"] = T(0, 0, np.sign(5 - i) * PITCH / 2) @ a; out[f"leg_{sd}{i}_lower"] = np.linalg.inv(a) @ b
    return out


def check_clip(k):
    if k.clip != "pipe_folded":
        return
    p = np.concatenate([g[0] for g in k.m.geometry(0, k.clip, 0.0)]); at = lambda W, n: W[k.ix(n), :3, 3]
    off = max(abs((at(k.W[0], f"leg_{s}{i}_upper") - at(k.W0, f"leg_{s}{i}_upper"))[[0, 2]]).max() for s in SIDES for i in range(1, 10)); k.report(off < 0.001, "腿根还接在管子上", f"最多错开 {off * 1000:.2f} 毫米")
    k.report(-0.006 < p[:, 1].min() < 0.006, "装管子时贴着墙", f"最低 {p[:, 1].min() * 1000:.1f} 毫米"); k.report(np.ptp(p[:, 0]) < 0.45 and p[:, 1].max() < 0.32, "装管子时腿收在两侧", f"宽 {np.ptp(p[:, 0]):.3f}，离墙最高 {p[:, 1].max():.3f}")


def measure(geo):
    a = np.concatenate([g[0] for g in geo]); c = np.concatenate([g[0] for g in geo if g[5]["name"].endswith("copper_aged")])
    return {"全长": (np.ptp(a[:, 2]), 3.0, 0.04), "铜管粗": (np.ptp(c[:, 0]), 0.23, 0.01), "贴地高": (a[:, 1].max(), 0.368, 0.01), "脚尖落地": (a[:, 1].min(), 0.0, 0.006)}


def unroll(parts):
    """绕一圈的部件整圈摊成一条：U 沿剖面的弧长，V 绕圈，单位米。自动展开会切成小块，花纹在块和块之间断开。"""
    for name in ("gum", "gullet", "flange", "lip_flange"):
        q = parts[name]["lo"][2]
        for n, (mat, V, F, _) in enumerate(q):
            V, k = np.unique(np.round(V, 6), axis=0, return_inverse=True); F = k.reshape(-1)[F]; rad = np.hypot(V[:, 0], V[:, 2]); th = np.arctan2(V[:, 0], V[:, 2])
            col = np.round(th / (2 * np.pi) * 32).astype(int) % 32 if name == "gullet" else np.round(np.degrees(th), 1) % 360      # 喉咙是 32 列，加厚后角度有一点偏
            e = np.unique(np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), axis=1), axis=0); e = e[col[e[:, 0]] == col[e[:, 1]]]
            near = [[] for _ in V]
            for a, b in e:
                near[a].append(b); near[b].append(a)
            path = {}                                      # 一列一列沿剖面走
            for c in np.unique(col):
                m = np.flatnonzero(col == c); ends = [v for v in m if len(near[v]) == 1]; v = max(ends or m, key=lambda x: (round(rad[x], 3), -V[x, 1])); w = [v]
                while (go := [x for x in near[w[-1]] if x not in w]):
                    w.append(min(go, key=lambda x: V[x, 1]) if len(w) == 1 else go[0])
                assert len(w) == len(m), (name, c, len(w), len(m)); path[c] = np.array(w)
            assert len({len(w) for w in path.values()}) == 1, name
            step = np.mean([np.linalg.norm(np.diff(V[np.r_[w, w[:1]]], axis=0), axis=1) for w in path.values()], 0); at = np.zeros(len(V), int)
            for w in path.values():
                at[w] = np.arange(len(w))
            arc = np.r_[0, np.cumsum(step)]; last = len(step) - 1; i = at[F]; i = np.where((i == 0) & (i.max(1, keepdims=True) == last) & (last > 1), last + 1, i)      # 剖面闭合的，最后一段接回起点
            a = th[F]; a = np.where(a - a.max(1, keepdims=True) < -np.pi, a + 2 * np.pi, a); r = {"gum": 0.133, "gullet": 0.080}.get(name, float(np.median(rad))); f = F.reshape(-1)
            u, g = np.unique(np.round(np.concatenate([V[f], arc[i].reshape(-1, 1), a.reshape(-1, 1) * r], 1), 6), axis=0, return_inverse=True); q[n] = (mat, u[:, :3], g.reshape(-1, 3), u[:, 3:])


def make():
    bones, pl = [], []
    B = lambda n, p, M: bones.append(Bone(n, p, M))
    axis = R("x", 90) @ R("y", 180)                                  # 部件的长向转到 +Z，-Y 那面朝上
    B("root", None, np.eye(4)); B("middle", "root", T(0, H, 0)); B("body", "middle", T(0, H, 0)); sockets = {}      # body 是空骨头，检查脚本拿它当身体的朝向
    for e, s in ENDS.items():
        par = "middle"
        for i in range(1, 6):
            B(f"{e}_{i:02d}", par, T(0, H, s * (0.5 + i - 1) * PITCH)); par = f"{e}_{i:02d}"
        B(f"{e}_tip", par, T(0, H, s * 5.5 * PITCH))
    for k in range(-5, 6):
        n = name(k); c = T(0, H, k * PITCH)
        pl.append(Place("tube_end" if abs(k) == 5 else "tube", c @ (np.eye(4) if k >= 0 else R("y", 180)) @ axis @ R("y", SPIN[k]), n, group="tube", tex=1.0, uv="tube", variant=abs(k) % 3, keep=lambda p, f: (f[:, 0] * p[:, 0] + f[:, 1] * (p[:, 1] - H)) > 0.05))
        for s in (1, -1):
            if k * s == 5:
                continue
            m = c @ (np.eye(4) if s > 0 else R("y", 180)) @ axis
            pl += [Place("flange", m, n, group="tube", tex=0.9, uv="keep", keep=outside(0.105)), Place("bolt", m, n, group="tube", tex=1.2, lod_max=1, keep=lambda p, f, z=k * PITCH + s * 0.0975, s=s: s * (p[:, 2] - z) < -0.0004)]
    for j in range(-5, 5):                                           # 十圈肉
        z = (j + 0.5) * PITCH; a, b = name(j), name(j + 1); g = f"gum_{j + 6:02d}"; B(g, a, T(0, H, z))
        pl.append(Place("gum", T(0, H, z) @ axis, a, group="gum", tex=0.8, uv="keep", mask=sunk(0.28, 0.3), skin=gum_skin(a, b, g, z))); sockets[f"gum_{j + 6:02d}"] = (a if j >= 0 else b, T(0, H, z))
    # 两头的嘴
    for e, s in ENDS.items():
        n = f"{e}_05"; f = T(0, H, s * 5.5 * PITCH) @ (np.eye(4) if s > 0 else R("y", 180)); m = f @ axis
        pl += [Place("lip_flange", m, n, group="tube", tex=1.0, uv="keep"), Place("lip_bolt", m, n, group="tube", tex=1.2, lod_max=1), Place("gullet", m, n, group="throat", tex=0.7, uv="keep", lod_max=2, mask=sunk(0.38, 0.3, (-0.075, -0.004))), Place("gullet_end", m, n, group="throat", tex=0.4, lod_max=1, mask=sunk(0.1))]
        for i in range(6):
            a = np.radians(60 * i); d = np.array([np.cos(a), np.sin(a), 0]); p = np.array([0, H, s * (5.5 * PITCH + 0.008)]) + d * 0.100
            q = bone_frame(p, p - d, (0, 0, s)); B(f"{e}_petal_{i + 1}", n, q); pl += [Place("petal", q, f"{e}_petal_{i + 1}", group="petal", tex=1.1), Place("petal_pin", q, f"{e}_petal_{i + 1}", group="petal", tex=0.8, lod_max=1)]
        sockets[f"mouth_{e}"] = (n, f @ T(0, 0, 0.02))
    # 小腿：l1 在 front_04，l5 在正中，l9 在 back_04
    for sd, x in SIDES.items():
        for i in range(1, 10):
            k = 5 - i; p = [np.array([x * r, y, k * PITCH]) for r, y in LEG]; out = np.array([x, 0, 0.0]); u = f"leg_{sd}{i}_upper"; w = f"leg_{sd}{i}_lower"
            a, b = bone_frame(p[0], p[1], (0, 1, 0)), bone_frame(p[1], p[2], out); B(u, name(k), a); B(w, u, b); B(f"leg_{sd}{i}_foot", w, T(*p[2]))
            pl += [Place("socket_stub", bone_frame([x * 0.108, H, k * PITCH], [x, H, k * PITCH]), name(k), group="leg", tex=0.9, lod_max=2), Place("leg_upper", a, u, group="leg"), Place("leg_knee", b, w, group="leg", lod_max=2), Place("leg_lower", b, w, group="leg"),
                   Place("leg_sinew", b @ T(0, 0, -0.0200), w, group="leg", tex=0.6, lod_max=1, mask=sunk(0.08))]
    return Asset("passing_pipe", bones, pl, prepare=unroll, sockets=sockets, clips={"pipe_folded": (1.0, 1, lambda t: disguise())}, rig_notes={"forward": "+Z", "up": "+Y", "units": "m", "limits_deg": {"petal": {"x": [0, 132]}, "joint": {"xy": [-28, 28]}, "gum": {"scale": [1.0, 1.35]}}}, res=2048, cage=0.006, micro=0.008, lods=(0.5, 0.22, 0.08), lod_err=(0.0015, 0.005, 0.014))
