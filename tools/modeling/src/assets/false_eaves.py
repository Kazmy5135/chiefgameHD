"""借檐的：蹲着是一间斜顶小雨棚，站起来露出柱腿上的眼、水槽里的牙、棚底的上牙膛。单位米，+Y 上，+Z 前，左侧是 +X。尺寸依据 DESIGN.md 1.4-5；铁皮和木料的做法跟真雨棚 tin_shed 一致。骨架在 src/sculta/false_eaves/skeleton.json。"""
import numpy as np
from scipy.interpolate import LinearNDInterpolator, PchipInterpolator

from assets import _soft
from assets._heavy import FRONT, SIDES, Skeleton, same_view
from pipeline.anim import smooth
from pipeline.assemble import Asset, Place
from pipeline.xf import R, S, T, bone_frame

TILT = 13.0; K = np.tan(np.radians(TILT)); ROOF = 2.727           # 棚顶坡度；z=0 处铁皮的高度
roof = lambda z: ROOF - K * z
SLOPE = np.array([0, -np.sin(np.radians(TILT)), np.cos(np.radians(TILT))])
RAFT = T(0, ROOF, 0) @ R("x", TILT)                               # 棚顶平面坐标：+Y 垂直铁皮朝上，+Z 顺坡朝前
HIPS = {f"leg_{s}{k}_hip": (0, 1, 0) for s in "lr" for k in "12"}        # 胯平躺着朝前后，背侧朝上
EYE_FACE = 1.377                                                  # 眼睛处腿面鼓到这么靠前
EYE = (1.41, 1.45, 1.301)                                         # 左眼珠中心，右边镜像
VIEW = dict(at=(0, 1.55, 0), dist=12, h=2.3, fov=26, r=4)


# ----- 形体加工 -----
def almond(V, ex, ey=EYE[1]):
    """离眼裂多远：d<1 在眼裂里，越往外越圆、越往上下拉长（和 flesh.sculta 里的 rim 同一条式子，这里反着解）；还返回相对眼心的 x、y。"""
    x, y = V[:, 0] - ex, V[:, 1] - ey; lo, hi = np.zeros(len(V)), np.full(len(V), 6.0)
    for _ in range(18):
        d = (lo + hi) / 2; c = np.minimum(1, np.abs(x) / (0.083 * np.maximum(0.02, 1 + 0.30 * (d - 1)))) ** 2; h = 0.055 * np.maximum(0.02, 1 + 1.15 * (d - 1)) * np.sqrt(1 - c) * (1 - 0.30 * c * np.clip(1.86 - d, 0, 1)); inn = np.abs(y) < h
        hi = np.where(inn, d, hi); lo = np.where(inn, lo, d)
    return hi, x, y


def swell(V, ex, amp):
    """眼睛周围整个鼓起来一包。只往正前方推。"""
    _, x, y = almond(V, ex); o = amp * np.exp(-(x / 0.110) ** 2 - (y / 0.180) ** 2) * _soft.sstep(1.23, 1.29, V[:, 2])
    return np.c_[0 * o, 0 * o, o]


def socket(V, ex):
    """腿面上挖眼窝；眼睑外头还有几道木褶子。"""
    d, x, y = almond(V, ex); o = -0.040 * (1 - _soft.sstep(1.30, 1.72, d)) + 0.0035 * np.sin(2 * np.pi * d / 0.5) * np.exp(-((d - 2.6) / 0.4) ** 2)
    return np.c_[0 * o, 0 * o, o * _soft.sstep(1.23, 1.29, V[:, 2])]


LIP = PchipInterpolator([0.80, 0.86, 0.97, 1.08, 1.20, 1.34, 1.48, 1.62, 1.78, 1.96, 2.20, 2.4], [-0.045, -0.036, -0.012, 0.010, 0.0185, 0.011, 0.0010, 0.0085, 0.0020, 0.0045, -0.004, -0.008])      # 眼睑的剖面：里沿收进去，一道厚边，两道褶


def eyelid_fold(face):
    """把平铺的一圈眼睑贴到腿面 face(x, y) 上。V 以眼心为原点。"""
    def fn(V):
        d, x, y = almond(V, 0.0, 0.0); a = np.arctan2(y, x); d = d + 0.04 * np.sin(3 * a + 0.8) * _soft.sstep(1.1, 1.6, d); o = LIP(np.clip(d, 0.8, 2.4))
        return np.c_[0 * o, 0 * o, face(np.c_[x, y]) + o]
    return fn


def notch(V, k):
    """小腿中段烧掉一块：朝外偏前的一面凹进去，上下沿是斜茬。V 是未镜像的左腿坐标。"""
    return NOTCH[k % 4](V)


def _notch(az, y0, y1, dep):
    def fn(V):
        cx, cz = 1.43, np.sign(V[:, 2].mean()) * 1.22; a = np.arctan2(V[:, 0] - cx, V[:, 2] - cz); da = (a - az + np.pi) % (2 * np.pi) - np.pi; y = V[:, 1] + 0.05 * da
        w = np.exp(-(da / 0.75) ** 4) * _soft.sstep(y0, y0 + 0.05, y) * (1 - _soft.sstep(y1 - 0.022, y1, y)); r = np.c_[V[:, 0] - cx, 0 * a, V[:, 2] - cz]; r /= np.linalg.norm(r, axis=1, keepdims=True)
        return -dep * w[:, None] * r
    return fn


NOTCH = [_notch(1.25, 0.55, 0.80, 0.036), _notch(0.95, 0.60, 0.83, 0.032), _notch(1.5, 0.52, 0.78, 0.034), _notch(-1.3, 0.58, 0.84, 0.030)]


def bark(seed, ex=None):
    """木头：顺纹的长裂口和细沟，绕着眼睛流过去。"""
    def fn(V, N):
        cx = np.interp(V[:, 1], [0.2, 1.2, 2.9], [1.451, 1.41, 1.36]); cz = np.sign(V[:, 2].mean()) * 1.22; a = np.arctan2(V[:, 0] - cx, V[:, 2] - cz); y = V[:, 1]; s = 0.11 * a; keep = np.ones(len(V))
        if ex is not None:
            d, x, ey = almond(V, ex); q = np.hypot(x, ey * 0.8); f = np.exp(-(np.abs(a) / 1.2) ** 4); s = s * (1 - f * np.minimum(0.98, (0.095 / np.maximum(q, 0.02)) ** 2)); keep = _soft.sstep(1.0, 1.5, d)
        c, k = np.cos(s / 0.11) * 0.11, np.sin(s / 0.11) * 0.11                                                      # 绕一圈接得上
        G = lambda f, g, sd: _soft.fbm(np.c_[c * f, y * g, k * f], 3, seed + sd)
        big = 1 - _soft.sstep(0.0, 0.030, np.abs(G(9, 0.9, 0) + 0.05 * G(60, 9, 1))); mid = 1 - _soft.sstep(0.0, 0.05, np.abs(G(30, 2.2, 2))); gate = _soft.sstep(-0.05, 0.12, G(6, 1.6, 3))
        o = -0.018 * big * gate - 0.0028 * mid - 0.0020 * np.abs(np.sin(70 * (s / 0.11) * 0.11 * 6 + 14 * G(14, 1.5, 4))) + 0.010 * G(12, 2.0, 5)
        return N * (o * keep)[:, None], np.zeros(len(V))
    return fn


def charcoal(seed):
    """焦炭：一格一格的鳄鱼皮，格子中间鼓、缝深。"""
    def fn(V, N):
        cz = np.sign(V[:, 2].mean()) * 1.22; a = np.arctan2(V[:, 0] - 1.43, V[:, 2] - cz); P = np.c_[np.cos(a) * 2.6, V[:, 1] * 20, np.sin(a) * 2.6]; P = P + 0.35 * np.c_[_soft.fbm(P * 0.8, 2, seed), _soft.fbm(P * 0.8, 2, seed + 1), _soft.fbm(P * 0.8, 2, seed + 2)]
        w = _soft.worley(P, seed); f1 = w[:, 0]; g = _soft.sstep(0.0, 0.13, w[:, 1])
        return N * (-0.010 * (1 - g) + 0.003 * g * (1 - f1) + 0.0012 * (_soft.fbm(V * 40, 3, seed)))[:, None], np.zeros(len(V))
    return fn


def scorch(V, seed):
    """离烧焦边沿多远（米，乘过坡度）：正的在焦炭里，负的在外；边沿参差。外加从柱心往外的方向。"""
    cz = np.sign(V[:, 2].mean()) * 1.22; a = np.arctan2(V[:, 0] - 1.43, V[:, 2] - cz); y = V[:, 1] + 0.20 * (_soft.fbm(np.c_[np.cos(a) * 1.0, V[:, 1] * 1.5, np.sin(a) * 1.0], 2, seed))
    r = np.c_[V[:, 0] - 1.43, 0 * a, V[:, 2] - cz]; r /= np.linalg.norm(r, axis=1, keepdims=True); return 0.22 * np.minimum(y - 0.52, 0.83 - y), r


def char_shell(V, seed):
    """焦炭壳：中间比木头高 4 毫米，边上斜着沉进木头里。"""
    t, r = scorch(V, seed); return r * np.clip(t, -0.03, 0.004)[:, None]


def char_bed(V, seed):
    """焦炭底下的木头让开。"""
    t, r = scorch(V, seed); return r * -np.clip(t - 0.004, 0, 0.014)[:, None]


def prepare(parts):
    def warp(n, fn):
        """低模、高模一起推。"""
        for q in ("lo", "hi"):
            parts[n][q][2][:] = [(m, V + fn(V), F, uv) for m, V, F, uv in parts[n][q][2]]

    def sculpt(n, h, fn):
        parts[n]["hi"][2][:] = _soft.sculpt_cached("false_eaves", n, parts[n]["hi"][2], h, fn)
    def face(n):
        """腿正面的高度：以眼心为原点的 (x, y) -> z。"""
        V = parts[n]["hi"][2][0][1]; V = V[(V[:, 2] > 1.27) & (np.abs(V[:, 1] - EYE[1]) < 0.25)]; return LinearNDInterpolator(V[:, :2] - EYE[:2], V[:, 2], fill_value=1.27)
    def crease(V, N):
        """眼睑上的木纹：绕着眼睛一圈圈走，夹几道裂。"""
        d, x, y = almond(V, 0.0, 0.0); a = np.arctan2(y, x); q = lambda f, sd: _soft.fbm(np.c_[d * f, np.cos(a) * 1.1, np.sin(a) * 1.1], 3, sd); w = _soft.sstep(0.95, 1.15, d)
        return N * (w * (-0.0045 * (1 - _soft.sstep(0.0, 0.10, np.abs(q(2.4, 5)))) - 0.0015 * (1 - _soft.sstep(0.0, 0.08, np.abs(q(8, 6)))) + 0.0012 * q(4, 7)))[:, None], np.zeros(len(V))

    def graft(n, rim):
        """眼睑并进大腿：同一块料，颜色才一样。两边用一片藏在底下的小三角连着。"""
        for q in ("lo", "hi"):
            m, V, F, uv = parts[n][q][2][0]; _, V2, F2, uv2 = parts[rim][q][2][0]; V2 = V2 + [EYE[0], EYE[1], 0]; e = np.cross(V2[F2[:, 1]] - V2[F2[:, 0]], V2[F2[:, 2]] - V2[F2[:, 0]]); F2 = F2[e[:, 2] > 0.02 * np.linalg.norm(e, axis=1)]
            u = np.unique(F2); a = u[np.argmax(V2[u, 1])]; f = F[np.argmin(np.linalg.norm(V[F].mean(1) - V2[a], axis=1))]; tie = np.stack([V2[a], V[f[0]], V[f[1]]]); k = uv.shape[1]
            tu = np.array([[100, 0], [100.01, 0], [100, 0.01]]) if k == 2 else np.zeros((3, 1)); off = np.array([50.0, 0]) if k == 2 else 0.0
            parts[n][q][2][:] = [(m, np.concatenate([V, V2, tie]), np.concatenate([F, F2 + len(V), [[len(V) + len(V2), len(V) + len(V2) + 1, len(V) + len(V2) + 2]]]), np.concatenate([uv, uv2 + off, tu]))]
        parts.pop(rim)
    i = 0
    for k in "12":
        for s in "lr":
            ex = EYE[0] if k == "1" else None
            if ex:
                n = f"thigh_{s}1"; f = face(n); warp(n, lambda V, h=EYE_FACE - f(np.zeros((1, 2)))[0]: swell(V, ex, h)); f = face(n); warp(f"eye_rim_{s}", eyelid_fold(f)); warp(n, lambda V: socket(V, ex))
                sculpt(f"eye_rim_{s}", 0.0032, crease)
            warp(f"shin_{s}{k}", lambda V, i=i: char_bed(V, 40 + i) + NOTCH[i](V)); warp(f"char_{s}{k}", lambda V, i=i: char_shell(V, 40 + i) + NOTCH[i](V))
            sculpt(f"thigh_{s}{k}", 0.0055, bark(10 + 7 * i, ex)); (graft(f"thigh_{s}1", f"eye_rim_{s}") if ex else None); sculpt(f"shin_{s}{k}", 0.008, bark(13 + 7 * i)); sculpt(f"char_{s}{k}", 0.006, charcoal(3 + i)); i += 1

    def meat(amp, f, dots=0.0):
        """湿肉：小疙瘩和横褶。"""
        def fn(V, N):
            n = _soft.fbm(V * f, 4, 5); w = _soft.worley(V * f * 2.4, 2)
            return N * (amp * n + dots * np.maximum(0, 0.5 - w[:, 0]))[:, None], np.clip(0.5 + 2.0 * n, 0, 1)
        return fn
    sculpt("palate", 0.022, meat(0.012, 22, 0.006)); sculpt("back_flesh", 0.03, meat(0.016, 12)); sculpt("uvula", 0.006, meat(0.004, 30, 0.003)); sculpt("gum", 0.007, meat(0.006, 30, 0.003))
    for n in ("hip_flesh", "knee_flesh", "ankle_flesh", "sole"):
        sculpt(n, 0.007, meat(0.007, 28, 0.004))

    def grain(V, N):                                                 # 木板：顺着 X 的细沟和几道深裂
        g = lambda a, b, sd: _soft.fbm(np.c_[V[:, 0] * a, V[:, 1] * b, V[:, 2] * b], 3, sd); c = 1 - _soft.sstep(0.0, 0.035, np.abs(g(1.6, 16, 2)))
        return N * (-0.0030 * c * _soft.sstep(-0.05, 0.15, g(2.5, 6, 3)) + 0.0016 * g(5, 60, 4) - 0.0010 * (1 - _soft.sstep(0.0, 0.08, np.abs(g(3, 40, 5)))))[:, None], np.zeros(len(V))
    for n, h in [(f"sign_{i}", 0.004) for i in (1, 2, 3)] + [(n, 0.012) for n in ("eave_board", "eave_back", "barge", "barge_b", "joist_f", "joist_b")]:
        sculpt(n, h, grain)
    for i in (1, 2, 3, 4):                                           # 牙根发褐，牙身几道竖棱
        sculpt(f"tooth_{i}", 0.004, lambda V, N: ((N * (0.0012 * _soft.fbm(np.c_[V[:, 0] * 90, V[:, 1] * 6, V[:, 2] * 90], 3, 1))[:, None]), 0.9 * _soft.sstep(-0.13, 0.02, V[:, 1]) ** 1.5))

    def rings(V, N):                                                 # 木节疤：绕着中心一圈圈年轮，边上裂几道
        r = np.hypot(V[:, 0] * 0.8, V[:, 1]) + 0.004 * (_soft.fbm(V * 40, 2, 3)); a = np.arctan2(V[:, 1], V[:, 0]); w = 1 - _soft.sstep(0.0, 0.10, np.abs(np.sin(2.5 * a + 0.8)))
        return N * (0.0016 * np.sin(r * 2 * np.pi / 0.0095) - 0.004 * w * _soft.sstep(0.015, 0.05, r))[:, None], np.zeros(len(V))
    sculpt("lid", 0.003, rings)
    sculpt("boot", 0.012, lambda V, N: (N * (0.004 * _soft.fbm(V * 7, 2, 8) - 0.012 * np.clip(_soft.fbm(V * 6 + 3, 2, 2) - 0.30, 0, 1))[:, None], np.zeros(len(V))))
    sculpt("band", 0.008, lambda V, N: (N * (0.0025 * _soft.fbm(V * 10, 2, 6))[:, None], np.zeros(len(V))))


# ----- 权重 -----
def palate_skin(P):
    """四段牙膛沿前后平滑过渡，四周一圈跟着棚顶不动：往下鼓的时候像真的肉。"""
    z = np.clip((0.9 - P[:, 2]) / 0.6, 0, 3); W = np.zeros((len(P), 5)); i = np.minimum(z.astype(int), 2); f = _soft.sstep(0, 1, z - i); k = np.arange(len(P)); W[k, i] = 1 - f; W[k, i + 1] = f
    e = 1 - _soft.sstep(0.92, 1.20, np.abs(P[:, 0])); e = e * (1 - _soft.sstep(0.98, 1.08, P[:, 2])) * (1 - _soft.sstep(1.12, 1.22, -P[:, 2])); W[:, :4] *= e[:, None]; W[:, 4] = 1 - e
    return ["palate_1", "palate_2", "palate_3", "palate_4", "body"], W


def uvula_skin(P):
    y = np.array([2.60, 2.497, 2.297, 2.097, 1.927]); names = ["body", "tongue_1", "tongue_2", "tongue_3", "tongue_tip"]; W = np.zeros((len(P), 5)); c = np.array([2.53, 2.297, 2.097, 1.935]); w = np.array([0.045, 0.065, 0.065, 0.03]); acc = np.ones(len(P))
    for i in range(4):
        t = _soft.sstep(-w[i], w[i], c[i] - P[:, 1]); W[:, i] = acc * (1 - t); acc = acc * t
    W[:, 4] = acc; return names, W


# ----- 装配 -----
def make():
    sk = Skeleton("false_eaves", HIPS); pl = []; at = sk.at
    def add(part, M, bone, **k):
        k.setdefault("atlas", "wood"); pl.append(Place(part, M, bone, **k))
    # ----- 棚顶：五片铁皮，奇偶抬高 2.2 厘米，和真雨棚一样搭着 -----
    for i in range(5):
        M = RAFT @ T(0.69 * (2 - i), 0.022 * (i % 2), 0); add(f"tin_{i + 1}", M, f"sheet_{i + 1}", atlas="tin", group="roof"); add("tin_nail", M, f"sheet_{i + 1}", atlas="tin", group="roof", lod_max=0)
    # ----- 水槽和里头的牙 -----
    for e, k in (("front", 1), ("back", -1)):
        a = "a" if k > 0 else "b"; Y = np.eye(4) if k > 0 else R("y", 180); G = T(0, 2.340 if k > 0 else 2.970, 1.452 * k) @ Y; g = f"gutter_{e}"
        add(f"gutter_{a}", G, g, atlas="tin", group=g); add(f"bead_{a}", G, g, atlas="tin", group=g, lod_max=2); add(f"drip_{a}", G, g, atlas="tin", group=g)
        for x in (-1.728, 1.728):
            add("end_cap", G @ T(x, 0, 0), g, atlas="tin", group=g)
        for x in (-1.60, -0.58, 0.56, 1.60):
            add("strap", G @ T(x, 0, 0), g, atlas="tin", group=g, lod_max=2); add("strap_top", G @ T(x, 0, 0), g, atlas="tin", group=g, lod_max=1)
        b = f"teeth_{e}"; P = T(*at[b]) @ Y; rng = np.random.default_rng(3 + k)
        for i in range(16):                                         # 收着的时候横躺在檐板上头，尖朝里；翻下来就挂在水槽后头
            t = int(rng.integers(1, 5)); add(f"tooth_{t}", P @ T(0.2 * i - (1.58 if k > 0 else 1.5) + 0.012 * rng.normal(), 0.004 * rng.normal(), 0) @ R("y", 4 * rng.normal()) @ S(1 if rng.random() < 0.5 else -1, 1, 1) @ R("x", 90) @ S(1, 1.08, 1), b, atlas="flesh", group=b, tex=0.9, variant=i % 2, near=-1)
        add("tooth_rail", P @ R("x", 90), b, atlas="tin", group=b); add("gum", P @ T(0, 0.016, -0.014), b, atlas="flesh", group=b, near=0.9, tex=0.5)
        add("eave_board" if k > 0 else "eave_back", T(0, 2.247 if k > 0 else 2.876, 1.220 * k) @ Y, "body", group="frame")
    # ----- 棚架 -----
    for n, y, z in (("joist_f", 2.335, 1.092), ("joist_b", 2.900, -1.092)):
        add(n, T(0, y, z) @ R("y", 0 if z > 0 else 180) @ R("x", 90), "body", group="frame")
    for x in (1, -1):
        c = RAFT @ T(1.705 * x, -0.105, 0); m = np.eye(4); m[:3, :3] = np.c_[SLOPE, [x, 0, 0], np.cross(SLOPE, [x, 0, 0])]; m[:3, 3] = c[:3, 3]; add("barge" if x > 0 else "barge_b", m, "body", group="frame")
    for s, x in SIDES.items():
        for k, z in ((1, 0.90), (2, -0.90)):
            c = np.array([1.36 * x, roof(z) - 0.140, z]); add("hip_f" if k == 1 else "hip_b", bone_frame(c, c + SLOPE * (1 if k == 1 else -1), (0, 1, 0)), f"leg_{s}{k}_hip", group="frame", variant=0 if s == "l" else 1)
    # ----- 牙膛、小舌、价目牌 -----
    add("palate", np.eye(4), "palate_2", skin=palate_skin, atlas="flesh", group="palate", near=0.6, keep=lambda c, n: n[:, 1] < 0.02); add("back_flesh", np.eye(4), "body", atlas="flesh", group="palate", tex=0.25, near=0.5, keep=lambda c, n: n[:, 1] > 0.3)
    U = T(*at["tongue_1"]); add("uvula", U, "tongue_1", skin=uvula_skin, atlas="flesh", group="uvula", near=0.8)
    B = T(0, 1.942, 0.066) @ R("z", -1.2)
    for i in (1, 2, 3):
        add(f"sign_{i}", B, "sign", group="sign", tex=1.3)
    for x in (-0.17, 0.18):
        add("sign_bar", B @ T(x, -0.175, -0.0135) @ R("y", 180), "sign", group="sign", tex=0.8, lod_max=2)
    # ----- 腿 -----
    for s, x in SIDES.items():
        m = S(x, 1, 1)
        for k in (1, 2):
            b = f"leg_{s}{k}_"; add(f"thigh_{s}{k}", m, b + "thigh", group="leg", tex=1.4 if k == 1 else 1.0, touch=0.2); add(f"shin_{s}{k}", m, b + "shin", group="leg"); add(f"char_{s}{k}", m, b + "shin", group="leg")
            kn = T(*at[b + "shin"]); add("band", kn @ T(0, -0.002, 0) @ R("y", 3 * x), b + "shin", group="leg")
            for a in (22, 112, 202, 292):
                add("band_rivet", kn @ R("y", a) @ T(0, 0, 0.1635) @ R("x", 90), b + "shin", group="leg", lod_max=1)
            add("knee_flesh", kn, b + "shin", blend=(b + "thigh", -0.07, 0.07), atlas="flesh", group=f"knee{k}", near=0.95, tex=0.5); add("hip_flesh", T(*at[b + "thigh"]) @ T(0, -0.03 if k == 1 else -0.06, 0), b + "hip", atlas="flesh", group=f"knee{k}", near=0.95, tex=0.5)
            f = at[b + "foot"]; bt = T(at[b + "boot"][0] + 0.006 * x, 0, f[2]) @ R("y", (4, -3)[k - 1] * x); add("boot", bt, b + "boot", group="boot"); add("sole", bt, b + "boot", atlas="flesh", group="boot", near=0.95, tex=0.5)
            add("ankle_flesh", T(*at[b + "boot"]) @ T(0, 0.012, 0), b + "boot", blend=(b + "shin", -0.04, 0.01), atlas="flesh", group="boot", near=0.95, tex=0.5)
        e = T(EYE[0] * x, EYE[1], EYE[2]); add("eyeball", e, f"eye_{s}", atlas="flesh", group="eye", uv_r=0.090, tex=1.6); add("lid", e, f"lid_{s}", group="eye", tex=1.6)
    sockets = {"mouth": ("body", T(0, 2.45, 0)), "drip_1": ("palate_1", T(0.5, 2.34, 0.8)), "drip_2": ("palate_2", T(-0.6, 2.50, 0.2)), "drip_3": ("palate_4", T(0.3, 2.75, -0.9)), "drip_uvula": ("tongue_tip", T(0, 1.82, 0.13)), "teeth_front": ("teeth_front", T(*at["teeth_front"])), "teeth_back": ("teeth_back", T(*at["teeth_back"])), "sign": ("sign", B)}
    for s in SIDES:
        sockets[f"eye_{s}"] = (f"eye_{s}", T(*at[f"eye_{s}"]))
        for k in (1, 2):
            n = f"leg_{s}{k}_foot"; sockets[f"leg_{s}{k}_ground"] = (n, T(*at[n]))
    notes = {"forward": "+Z", "up": "+Y", "units": "m", "rest": "蹲着装雨棚：牙横躺在檐板上头、眼皮合着像木节疤", "teeth_drop": "绕自己的 X 轴翻 90 度，牙尖朝下", "lid": "绕眼珠中心往上转 85 度睁开"}
    return Asset("false_eaves", sk.bones(), pl, prepare=prepare, sockets=sockets, rig_notes=notes, clips={"eaves_show": (8.0, 30, show(sk))}, cage=0.025, micro=0.018, lods=(0.45, 0.2, 0.09), lod_err=(0.006, 0.018, 0.05))


def awake(sk, teeth=1.0, lid=1.0, look=(0, 0)):
    d = {"teeth_front": R("x", -90 * teeth), "teeth_back": R("x", 90 * teeth)}
    for s in SIDES:
        d |= {f"lid_{s}": R("x", -108 * lid), f"eye_{s}": R("y", look[0]) @ R("x", look[1])}
    return sk.pose(d)


concept_pose = lambda sk: awake(sk)


def show(sk):
    """演示用的 8 秒循环，不是正式动作：装雨棚 -> 眼睁开 -> 牙翻下来、铁皮依次炸起、牙膛起浪 -> 收回去。"""
    rest = {b.name: b for b in sk.bones()}; local = {n: (np.linalg.inv(rest[b.parent].M) @ b.M if b.parent else b.M) for n, b in rest.items()}
    env = lambda t, a, b, c, d: float(smooth((t - a) / (b - a)) * (1 - smooth((t - c) / (d - c))))

    def fn(t):
        d = {}; w = env(t, 2.0, 2.8, 5.8, 6.8); sw = 9 * np.sin(2 * np.pi * t / 2)
        for i in range(5):
            u = 2.2 + 0.09 * i; d[f"sheet_{i + 1}"] = R("x", -11 * env(t, u, u + 0.15, u + 0.35, u + 0.9) - 2.5 * w)
        for i in range(4):
            d[f"palate_{i + 1}"] = T(0, -0.05 * w * (1 + np.sin(2 * np.pi * (t - 0.22 * i))), 0)
        d |= {"teeth_front": R("x", -92 * env(t, 2.2, 2.5, 5.6, 6.2)), "teeth_back": R("x", 92 * env(t, 2.4, 2.7, 5.5, 6.1)), "tongue_1": R("z", sw * w * 0.6) @ R("x", 6 * w * np.sin(np.pi * t)), "tongue_2": R("z", sw * w * 0.8), "tongue_3": R("z", sw * w * 0.6), "sign": R("y", 14 * w * np.sin(2 * np.pi * t / 2 + 1))}
        look = 28 * env(t, 1.6, 1.9, 3.0, 3.2) - 28 * env(t, 3.0, 3.2, 4.6, 4.9); blink = 1 - env(t, 4.0, 4.08, 4.12, 4.22)
        for s in SIDES:
            q = 0.12 * (s == "r"); d |= {f"lid_{s}": R("x", -108 * env(t, 0.9 + q, 1.3 + q, 6.4 + q, 6.8 + q) * blink), f"eye_{s}": R("y", look)}
        return {n: local[n] @ m for n, m in sk.pose(d).items()}
    return fn


def measure(geo):
    """检查用：名字 -> (量出来的, 设计值, 允许误差)，米。"""
    P = np.concatenate([g[0] for g in geo]); F = P[(P[:, 2] > 1.30) & (P[:, 1] > 2.0)]
    return {"总宽": (np.ptp(P[:, 0]), 3.4, 0.2), "最高（后沿）": (P[:, 1].max(), 3.05, 0.12), "前沿水槽底": (np.percentile(F[:, 1], 1), 2.22, 0.05), "脚底": (P[:, 1].min(), 0.0, 0.01)}


def compare(k):
    """和设定图 08 同机位并排。"""
    v = (8, (215, 421, 1275, 1435), (-5.4, 3.587, 24), (0, 1.545, 0), 4.42 * 1014 / 1060, concept_pose)
    for name, part, scale in (("ref", (0, 0, 1, 1), 1.3), ("sign", (0.36, 0.30, 0.66, 0.54), 3.0), ("leg", (0.13, 0.34, 0.30, 0.96), 2.4)):
        same_view(k, "false_eaves", name, *v, part=part, scale=scale, hips=HIPS)
