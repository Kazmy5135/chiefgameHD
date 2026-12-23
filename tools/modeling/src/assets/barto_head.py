"""巴尔托的头：脸和脖子、耳朵、毛线帽、眉毛、发茬、眼珠、眼皮、牙。单独一件，合成时由管线把 head_parts() 接到身体的骨架上。
形体的大形由 Sculta 出（src/sculta/barto_head/），脸的布线和雕刻在 _barto_face.py。参考 images/final/char_barto.jpg。单位米，+Y 上，脸朝 +Z，左侧是 +X。
会动的骨头都挂在 head 下，静止时朝向和世界一致：jaw 绕 X 转正数是张嘴（喊 18 度）；lid_* 是上眼皮，绕 X 转 BLINK 度闭上；lidlow_* 是下眼皮；eye_* 绕 Y、X 转是看左右、上下；brow_* 平移加绕 Z 转是皱眉、挑眉。"""
import tempfile
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from assets import _barto_face as face
from assets import _soft as soft
from pipeline import assemble
from pipeline.assemble import Asset, Bone, Place
from pipeline.xf import R, T, apply

NECK, HEAD, CHEST = np.array([0, 1.60, -0.02]), np.array([0, 1.70, 0.005]), np.array([0, 1.38, -0.02])      # 照 _barto_rig.py
AT = HEAD + [0, 0.040, 0.005]                   # 脸自己的原点（两耳之间）在世界的位置
SIDES = {"l": 1, "r": -1}
BLINK = 21.0
EAR = T(0.0905, 0.0270, -0.004) @ R("y", -24) @ R("x", -8)
MIRROR = np.diag([-1.0, 1, 1, 1])
RIBS, RIB = 60, 0.0125                          # 帽子一圈多少道罗纹，每道在展开里占多宽
TUFTS = 560                                     # 发际线底下渐疏的短发茬，几根
SKIN_TRIS, HAIR_TRIS, BROW_TRIS = 6760, 900, 340


def joints():
    """头自己带的骨头：名字 -> (父, 世界位置)。"""
    J = {"jaw": ("head", AT + face.PIVOT)}
    for s, x in SIDES.items():
        e = AT + face.EYE * [x, 1, 1]; J |= {f"eye_{s}": ("head", e), f"lid_{s}": ("head", e), f"lidlow_{s}": ("head", e), f"brow_{s}": ("head", AT + np.array([0.036 * x, 0.079, 0.112]))}
    return J


# ===== 形体加工 =====
def reduce(V, N, UV, F, tris):
    """整张高模减成低模，顶点都是原来的点，展开跟着走。"""
    with tempfile.TemporaryDirectory(dir=assemble.CACHE) as work:      # 合成件和单独的头可能同时在烘，各用各的临时目录
        F = assemble.simplify([{"P": V, "N": N, "uv": UV, "F": F}], (tris / len(F),), (0.02,), Path(work))[0][0]
    u, inv = np.unique(F, return_inverse=True); return V[u], inv.reshape(-1, 3), UV[u]


def ribs(V, N):
    """帽子的竖罗纹：一道道鼓起，中间窄沟；越往顶上越细，到帽顶收拢。"""
    a = np.arctan2(V[:, 0], V[:, 2]); r = np.hypot(V[:, 0], V[:, 2]); s = V[:, 1]; wob = 0.05 * soft.fbm(np.stack([a * 3, s * 25, 0 * a], 1), 2, 4); f = np.sqrt(np.sin(RIBS / 2 * (a + wob * 0.35)) ** 2 + 0.03); amp = np.interp(r, [0.012, 0.035, 0.08, 0.10, 0.112], [0.0004, 0.0013, 0.0019, 0.0020, 0.0024])
    pull = 0.0016 * soft.fbm(V * 22, 2, 8); inner = r < 0.0945 - 0.06 * np.maximum(s - 0.06, 0) * (s < 0.06); return np.where(inner & (s < 0.055), 0, amp * (f - 0.65)) + pull, np.zeros(len(V))


def hat_uv(V, F):
    """帽子的展开：U 顺着罗纹从帽口到帽顶，V 绕头走，每道罗纹固定占 RIB 米，材质贴图里的罗纹才对得上；接缝在后脑正中的沟里。返回 (V, F, UV)。"""
    c = V[F]; a = np.arctan2(c[..., 0], c[..., 2]); r = np.hypot(c[..., 0], c[..., 2]); ref = np.arctan2(c[..., 0].mean(1), c[..., 2].mean(1))[:, None]; a = ref + (a - ref + np.pi) % (2 * np.pi) - np.pi; a = np.where(r < 1e-6, ref, a)
    rings = np.unique(np.round(np.stack([np.hypot(V[:, 0], V[:, 2]), V[:, 1]], 1), 5), axis=0); path = [rings[np.argmax((rings[:, 0] < 0.085) & (rings[:, 1] < 0.04))]]; left = [q for q in rings if not np.array_equal(q, path[0])]
    while left:
        i = int(np.argmin([np.hypot(*(q - path[-1])) for q in left])); path.append(left.pop(i))
    path = np.array(path); s = np.r_[0, np.cumsum(np.hypot(*np.diff(path, axis=0).T))]; at = s[cKDTree(path).query(np.stack([r, c[..., 1]], -1))[1]]; uv = np.stack([at, a * RIBS / (2 * np.pi) * RIB], -1)
    _, i, inv = np.unique(np.round(np.concatenate([c, uv], -1).reshape(-1, 5), 6), axis=0, return_index=True, return_inverse=True); return c.reshape(-1, 3)[i], inv.reshape(-1, 3), uv.reshape(-1, 2)[i]


def relax(V, F, n):
    """拉普拉斯平滑，去掉一段段拼起来的棱。"""
    e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]); e = np.concatenate([e, e[:, ::-1]]); c = np.maximum(np.bincount(e[:, 0], minlength=len(V)), 1)
    for _ in range(n):
        V = 0.5 * V + 0.5 * np.stack([np.bincount(e[:, 0], V[e[:, 1], k], len(V)) for k in range(3)], 1) / c[:, None]
    return V


class Skin:
    """脸的低模、高模都按最近的格点取权重。"""
    tree = W = None
    names = ["head", "neck", "chest", "jaw", "brow_l", "brow_r"]

    @classmethod
    def learn(cls, P, V, bag):
        """P 是脸的格点，V 是网格的全部顶点：先是格点，再是下唇沿另存的一份，从 bag 起是嘴里。"""
        n = P.shape[0] * P.shape[1]; rows = len(face.pocket(np.zeros((3, 3)))); t = np.repeat(np.linspace(0, 1, rows), (len(V) - bag) // rows)
        low = np.concatenate([np.arange(n) // P.shape[1] > face.ROW_M, np.ones(bag - n, bool), t > 0.5]); base = np.concatenate([face.neck_weight(P).reshape(-1, 3), np.tile([1.0, 0, 0], (len(V) - n, 1))])
        edge = 0.5 * soft.sstep(0.022, face.MOUTH_W, np.abs(V[bag:, 0])); jaw = face.jaw_weight(V, low) * (base[:, 0] + 0.35 * base[:, 1]); jaw[bag:] = t * (1 - 2 * edge) + edge
        brows = np.stack([face.brow_weight(V), face.brow_weight(V * [-1, 1, 1])], 1); brows[bag:] = 0; brows *= (1 - jaw)[:, None]
        cls.tree, cls.W = cKDTree(V), np.concatenate([base * (1 - jaw - brows.sum(1))[:, None], jaw[:, None], brows], 1)


def prepare(parts):
    """用雕好的网格顶掉 Sculta 的头骨、脖子，再从它长出眉毛和发茬。"""
    raw = lambda n: (lambda h: (apply(h[3], h[2][0][1]), h[2][0][2]))(parts[n]["hi"]); I = np.eye(4); P = face.shape(raw("head_skull"), raw("head_neck")); del parts["head_skull"], parts["head_neck"]
    flat = face.unroll(P); V, F, UV, bag = face.mesh(P, flat); Skin.learn(P, V, bag); N = soft.vertex_normals(V, F)

    def put(name, mat, hi, lo):
        parts[name] = {"lo": (name, 0, [(mat, *lo)], I), "hi": (name, 0, [(mat, hi[0], hi[1], None)], I)}
    lo = reduce(V, N, UV, F, SKIN_TRIS); put("head_skin", "human_skin", (V, F), lo)      # 低模的顶点就是高模的点，权重按位置取
    for name, (v, f, uv), tris in (("head_brow", face.brow(P, flat), BROW_TRIS), ("head_hair", face.stubble_hair(P, flat), HAIR_TRIS)):
        put(name, "hair_dark", (v, f), reduce(v, soft.vertex_normals(v, f), uv, f, tris))
    tuft = face.tufts(P, flat, TUFTS); put("head_tuft", "hair_dark", tuft[:2], tuft)
    for name, up in (("head_lid", True), ("head_lidlow", False)):
        put(name, "human_skin", face.lid(up, 48, 20)[:2], face.lid(up, 12, 5))
    for name, y, k in (("head_teeth", -0.0060, 1), ("head_teethlow", -0.0035, -1)):
        put(name, "ivory_tooth", face.teeth(y, k, 10)[:2], face.teeth(y, k, 2))
    m, V, F, _ = parts["head_hat"]["lo"][2][0]; parts["head_hat"]["lo"][2][0] = (m, *hat_uv(V, F))
    m, V, F, _ = parts["head_hat"]["hi"][2][0]; V, F, _ = soft.weld(V, F); V, F, _ = soft.densify(V, F, np.zeros(len(F), np.int8), 0.0022); V = relax(V, F, 9); parts["head_hat"]["hi"][2][0] = (m, V + soft.vertex_normals(V, F) * ribs(V, soft.vertex_normals(V, F))[0][:, None], F, None)


def skin_of(P):
    return Skin.names, Skin.W[Skin.tree.query(P - AT)[1]]


# ===== 遮罩 =====
def skin_mask(P, c):
    c = c.copy(); c[:, 2] = face.beard(P); c[:, 3] = face.flush(P); c[:, 1] *= (1 - 0.55 * face.socket(P)) * (1 - 0.65 * face.scalp(P)); w = 0.7 * face.frown_lines(P)[:, None]; c[:, :2] += w * ([0.5, 1.0] - c[:, :2]); return c


def ear_mask(P, c):
    c = c.copy(); c[:, 2] = 0; c[:, 3] = 0.45 + 0.4 * soft.sstep(0.0, 0.012, P[:, 0]); return c


def lid_mask(P, c):
    c = c.copy(); c[:, 1] = np.clip(c[:, 1], 0.30, 0.38); c[:, 2] = 0; c[:, 3] = 0.3; return c


def dim(k, low=0.35):
    def fn(P, c):
        c = c.copy(); c[:, 1] = np.minimum(np.maximum(c[:, 1], low), k); return c
    return fn


# ===== 摆放 =====
def head_parts():
    """给合成用：返回 (骨头 [Bone]，摆放 [Place]，加工函数)。骨头都挂在身体的 head 下；摆放已经在世界坐标。"""
    J = joints(); bones = [Bone(n, p, T(*at)) for n, (p, at) in J.items()]; A = T(*AT); E = A @ T(*face.EYE); M = lambda s, m: m if s == "l" else MIRROR @ m; tilt = R("z", 5.7)
    pl = [Place("head_skin", A, "head", skin=skin_of, mask=skin_mask, atlas="head", tex=1.15, grain=(0, -1, 0), uv="keep"),
          Place("head_hat", A @ face.HAT, "head", atlas="head", tex=0.95, uv="keep"), Place("head_hair", A, "head", atlas="head", tex=0.85, uv="keep"), Place("head_tuft", A, "head", skin=skin_of, mask=dim(1.0, 0.8), atlas="head", tex=0.5, uv="keep", lod_max=2, group="tuft")]
    for s in SIDES:
        pl += [Place("head_ear", M(s, A @ EAR), "head", atlas="head", tex=1.2, mask=ear_mask), Place("head_brow", M(s, A), f"brow_{s}", atlas="head", tex=1.8, uv="keep"),
               Place("head_eye", T(*J[f"eye_{s}"][1]), f"eye_{s}", atlas="head", uv_r=0.0072, tex=0.8, mask=dim(0.9)),
               Place("head_lid", M(s, E @ tilt), f"lid_{s}", atlas="head", mask=lid_mask), Place("head_lidlow", M(s, E @ tilt), f"lidlow_{s}", atlas="head", mask=lid_mask)]
    pl += [Place("head_teeth", A, "head", atlas="head", tex=0.6, group="teeth", mask=dim(0.75, 0.55)), Place("head_teethlow", A, "jaw", atlas="head", tex=0.6, group="teeth", mask=dim(0.75, 0.55))]
    return bones, pl, prepare


def pose(jaw=0.0, blink=0.0, look=(0.0, 0.0), frown=0.0, nod=0.0, turn=0.0):
    """头上各骨的局部矩阵。jaw 度；blink 0-1；look (往他左边, 往上) 度；frown -1 挑眉 到 1 紧皱。"""
    J = joints(); base = {"chest": CHEST * 0, "neck": CHEST, "head": NECK}; at = {"neck": NECK, "head": HEAD, **{n: v[1] for n, v in J.items()}}; loc = lambda n: T(*(at[n] - (at[J[n][0]] if n in J else base[n])))
    out = {"head": T(*(HEAD - NECK)) @ R("y", turn) @ R("x", nod), "jaw": loc("jaw") @ R("x", jaw)}
    for s, x in SIDES.items():
        out |= {f"eye_{s}": loc(f"eye_{s}") @ R("y", look[0]) @ R("x", -look[1]), f"lid_{s}": loc(f"lid_{s}") @ R("x", BLINK * blink - 0.35 * look[1] - 5 * max(0, -frown)), f"lidlow_{s}": loc(f"lidlow_{s}") @ R("x", -3 * blink),
                f"brow_{s}": loc(f"brow_{s}") @ T(-0.0016 * x * frown, -0.0030 * frown, 0.0006) @ R("z", 7 * x * frown)}
    return out


# ===== 自检用的三段：静止、眨眼、喊 =====
bump = lambda t, a, b, c, d: float(soft.sstep(a, b, t) * (1 - soft.sstep(c, d, t)))
CLIPS = {"head_blink": (1.0, 30, lambda t: pose(blink=bump(t, 0.35, 0.42, 0.46, 0.60))),
         "head_shout": (1.2, 30, lambda t: pose(jaw=20 * bump(t, 0.15, 0.32, 0.75, 1.05), frown=bump(t, 0.05, 0.30, 0.80, 1.15), nod=-6 * bump(t, 0.1, 0.35, 0.75, 1.1))),
         "head_look": (2.0, 30, lambda t: pose(look=(18 * np.sin(np.pi * t), 5 * np.sin(2 * np.pi * t)), turn=10 * np.sin(np.pi * t)))}


def make():
    bones, places, prep = head_parts(); rig = [Bone("chest", None, T(*CHEST)), Bone("neck", "chest", T(*NECK)), Bone("head", "neck", T(*HEAD))]
    return Asset("barto_head", rig + bones, places, prepare=prep, clips=CLIPS, res=2048, lods=(0.5, 0.28, 0.10), lod_err=(0.0010, 0.0028, 0.008), cage=0.010, micro=0.004)


VIEW = {"at": tuple(AT + [0, 0.035, 0]), "dist": 1.6, "h": 0.15, "fov": 15, "r": 0.35, "ground": False}


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); return {"帽顶高": (P[:, 1].max(), 1.95, 0.02), "脖子底": (P[:, 1].min(), 1.50, 0.02), "两耳外宽": (np.ptp(P[P[:, 1] > 1.66][:, 0]), 0.225, 0.025)}


def compare(k):
    """上排：立绘里的头、同机位、正面、后侧（越肩镜头看到的）；下排：张嘴喊、闭眼、侧面、正后。"""
    ref = k.ref("char_barto.jpg", (0.4051, 0.0564, 0.6134, 0.2127), 900); m = k.model("barto_head"); v = k.Viewer(900, 900); v.set(sun=(-0.75, 0.75, 0.75), sun_col=(2.6, 2.3, 2.0), env=0.75, exposure=1.15, bg=((0.03, 0.05, 0.06), (0.06, 0.09, 0.10))); at = AT + [0, 0.045, 0.01]

    def shot(yaw, pitch, clip=None, t=0.0, dist=2.2, fov=9.6, look=at):
        a, b = np.radians(yaw), np.radians(pitch); return v.render([(m, m.geometry(0, clip, t), None)], tuple(look + dist * np.array([np.sin(a) * np.cos(b), np.sin(b), np.cos(a) * np.cos(b)])), tuple(look), fov, ground=False, shadow_r=0.32)
    top = [k.cv2.resize(ref, (900, 900), interpolation=k.cv2.INTER_CUBIC), shot(-27, -3), shot(0, 0), shot(-145, 14)]; low = [shot(-27, -3, "head_shout", 0.55), shot(-12, 0, "head_blink", 0.44), shot(-90, 0), shot(180, 8)]
    k.save(k.ROOT / "review/barto_head_vs_ref.jpg", np.concatenate([np.concatenate(top, 1), np.concatenate(low, 1)], 0)); k.save(k.ROOT / "review/barto_head_close.jpg", np.concatenate([shot(-27, -3, dist=1.4), shot(8, 0, dist=1.4)], 1))
