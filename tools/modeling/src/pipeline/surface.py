"""和引擎材质库对接的部分：材质名、米制 UV、遮罩的含义。
约定以材质库的 content/materials/README.md 为准，这里只照着算，不另立一套。"""
import re

import numpy as np
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components
from scipy.spatial import cKDTree

from . import mesh, uvpack, xf

# 配置名 -> (预览着色器里的编号, 类别)。类别决定遮罩 B、A 两个通道填什么
MATERIALS = {
    "iron_cast": (1, "metal"), "iron_hot": (1, "metal"), "copper_aged": (2, "metal"), "brass_worn": (3, "metal"), "corrugated_iron": (8, "metal"), "enamel_black": (17, "metal"), "dial_white": (23, "metal"), "rime_ice": (23, "plain"), "void_black": (17, "metal"), "iron_deck": (27, "metal"), "iron_plate": (28, "metal"),
    "keratin": (4, "horn"), "keratin_boiled": (4, "horn"), "keratin_plum": (30, "horn"), "ivory_tooth": (20, "horn"), "fingernail": (31, "horn"), "wet_flesh": (5, "flesh"), "flesh_sac": (9, "flesh"), "sac_skin": (9, "flesh"), "boiled_skin": (6, "flesh"), "belly_skin": (6, "flesh"), "king_hide": (21, "flesh"), "king_sac": (22, "flesh"), "joint_flesh": (22, "flesh"), "human_skin": (32, "flesh"), "king_cut": (39, "flesh"),
    "window_glass": (11, "pane"), "window_glass_sealed": (11, "pane"), "lamp_glass": (11, "plain"), "clear_glass": (11, "plain"), "funnel_water": (26, "plain"), "lamp_glass_red": (18, "plain"), "amber_eye": (7, "plain"), "amber_eye_lit": (7, "plain"), "round_eye": (7, "plain"), "human_eye": (7, "plain"), "rivet_eye": (29, "plain"), "flame": (10, "plain"),
    "furnace_core": (10, "plain"), "furnace_glow": (10, "plain"), "lamp_fat": (9, "flesh"),
    "cracked_rubber": (19, "plain"), "wood_plank": (12, "wood"), "wood_post": (12, "wood"), "charred_wood": (24, "wood"), "pier_stone": (13, "stone"), "tar": (14, "plain"), "mud_bed": (15, "plain"), "rope": (16, "plain"), "reed_grass": (25, "plain"), "steel_hook": (40, "metal"),
    "hair_dark": (33, "cloth"), "knit_cap": (34, "cloth"), "shirt_linen": (35, "cloth"), "work_cloth": (36, "cloth"), "leather_dark": (37, "cloth"), "leather_brown": (38, "cloth"),
}
# 早先脚本里的 M 号还认
ALIAS = {"M1_iron": "iron_cast", "M2_copper": "copper_aged", "M3_brass": "brass_worn", "M4_chitin": "keratin", "M5_flesh": "wet_flesh", "M6_boiled": "boiled_skin", "M7_eye": "amber_eye",
         "M7_core": "furnace_core", "M7_glass": "lamp_glass", "M8_tin": "corrugated_iron", "M9_fat": "lamp_fat"}
UV_MODE = {"amber_eye": "eye", "amber_eye_lit": "eye", "round_eye": "eye", "human_eye": "eye", "rivet_eye": "eye", "flame": "flame", "rope": "rope", "window_glass": "pane", "window_glass_sealed": "pane", "lamp_glass": "tube", "lamp_glass_red": "tube"}
# 肉类遮罩 A 是「发红」：往哪个颜色混、混多少。照材质库的 flushColor、flushAmount，只给预览用
FLUSH = {"wet_flesh": (0x8E2A20, 0.4), "boiled_skin": (0xA65E4C, 0.75), "king_hide": (0x6E2A2E, 0.7), "king_sac": (0x6A1C24, 0.35), "joint_flesh": (0x5E241C, 0.4), "human_skin": (0xA84A38, 0.55), "king_cut": (0x3A2416, 0.85)}
see_through = lambda name: ("glass" in name and "sealed" not in name) or name in ("funnel_water", "rime_ice")      # 预览里画成半透明的
OWN_COLOR = ("reed_grass",)            # 只读顶点色、不读烘焙图的材质，顶点色由 Place.color 给
per_piece = lambda name: kind(name) in ("wood", "stone") or name == "iron_deck"      # 每块料一个随机数、一个花纹错位，按摆放给，写在顶点上


def material(raw):
    name = ALIAS.get(raw, raw)
    if name not in MATERIALS:
        raise KeyError(f"材质库里没有 {raw}。能用的：{'、'.join(MATERIALS)}")
    return name


uv_mode = lambda name, wanted=None: wanted or UV_MODE.get(name, "plain")
METRIC = ("plain", "pane", "tube", "ring")     # 按米铺的；摆放时缩放了，花纹要跟着
preview_id = lambda name: MATERIALS[name][0]
kind = lambda name: MATERIALS[name][1]


def pieces(V, F):
    """每个顶点属于第几块互不相连的料。"""
    _, w = mesh.weld(V, 1e-5); g = w[F]; n = int(w.max()) + 1
    return connected_components(csr_matrix((np.ones(2 * len(F)), (np.r_[g[:, 0], g[:, 1]], np.r_[g[:, 1], g[:, 2]])), shape=(n, n)), False)[1][w]


def metric_uv(V, F, uv, L, X, mode, grain, radius):
    """逐角的米制 UV (m,3,2)。L：网格到部件局部；X：部件局部到世界（带缩放）。
    plain：沿用原来的展开，每个岛换算成米，再转到 U 顺着这块料的长向；其余是材质库规定的几种例外。"""
    if mode == "keep":
        return uv[F].copy()
    P = xf.apply(L, V) * np.linalg.norm(X[:3, :3], axis=0)          # 部件局部朝向，真实米数
    if mode == "plain":
        return _islands(P, F, uv, grain)
    c = P[F]; x, y, z = c[..., 0], c[..., 1], c[..., 2]
    if mode in ("eye", "pane"):                                      # 从 +Z 正前方投影
        if mode == "pane":
            return np.stack([x, -y], -1)
        r = radius or np.ptp(P[:, 0]) / 2
        return np.stack([0.5 + x / (2 * r), 0.5 - y / (2 * r)], -1)
    # 绕 Y 轴一圈的：同一个面里角度不能跨过接缝；轴上的点没有角度，借同面别的角的
    rad = np.hypot(x, z); th = np.arctan2(x, z) / (2 * np.pi); ok = rad > 1e-5; ref = np.take_along_axis(th, ok.argmax(1)[:, None], 1)
    th = ref + (th - ref + 0.5) % 1.0 - 0.5; th = np.where(ok, th, (th * ok).sum(1, keepdims=True) / np.maximum(1, ok.sum(1, keepdims=True)))
    r = radius or float(np.median(rad[ok])); y0, y1 = P[:, 1].min(), P[:, 1].max()
    if mode == "tube":
        return np.stack([th * 2 * np.pi * r, y1 - y], -1)
    if mode == "ring":
        return _ring(th, rad, y, radius)
    if mode == "flame":
        return np.stack([th, (y - y0) / (y1 - y0)], -1)
    if mode == "rope":
        return np.stack([(y - y0) / (2 * np.pi * r), th], -1)
    raise ValueError(f"没有这种 UV：{mode}")


def _ring(th, rad, y, radius):
    """绕 Y 轴一圈的箍、卷边：U 沿圈走，V 绕截面走，中心线可以上下起伏。接缝在背面（-Z）和贴着里侧的一面。"""
    n = 180; k = np.arange(-1, n + 1); b = ((th % 1.0) * n).astype(int).ravel() % n; c = np.maximum(np.bincount(b, minlength=n), 1e-9); full = np.flatnonzero(c > 0.5)
    mid = [np.interp(np.arange(n), full, (np.bincount(b, v.ravel(), n) / c)[full], period=n) for v in (rad, y)]       # 每 2 度一段的截面中心
    rc, yc = (np.interp((th % 1.0) * n - 0.5, k, m[k % n]) for m in mid); dr, dy = rad - rc, y - yc
    ph = np.arctan2(-dy, dr) / (2 * np.pi); ph = ph[:, :1] + (ph - ph[:, :1] + 0.5) % 1.0 - 0.5
    return np.stack([th * 2 * np.pi * (radius or float(np.median(rad))), ph * 2 * np.pi * float(np.median(np.hypot(dr, dy)))], -1)


def _long_axis(p):
    """一块料最长的方向；方方正正的就用 +Y。朝向取从根到尖（+Y），横着的取正方向。"""
    q = p - p.mean(0); w, v = np.linalg.eigh(q.T @ q); a = v[:, 2]
    if w[2] < 1.25 * w[1]:
        return np.array([0, 1.0, 0])
    k = 1 if abs(a[1]) > 0.3 else int(np.abs(a).argmax())
    return a * np.sign(a[k])


def _unsquash(e1, e2, t):
    """摆放时两个方向缩放不一样，展开就整体压扁了。按这个岛平均的变形拉回来，两个方向各算各的。"""
    d1, d2 = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]; det = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]; ok = np.abs(det) > 1e-14
    if not ok.any():
        return t
    e1, e2, d1, d2, det = e1[ok], e2[ok], d1[ok], d2[ok], det[ok]; du = (e1 * d2[:, 1:] - e2 * d1[:, 1:]) / det[:, None]; dv = (e2 * d1[:, :1] - e1 * d2[:, :1]) / det[:, None]; a = np.linalg.norm(np.cross(e1, e2), axis=1)
    G = np.array([[(a * (x * y).sum(1)).sum() for y in (du, dv)] for x in (du, dv)]) / max(a.sum(), 1e-14); w, v = np.linalg.eigh(G)
    return t @ (v * np.sqrt(np.maximum(w, 1e-6 * w[1] + 1e-20))) @ v.T


def _anchor(t, c, axis):
    """把一个岛挪到它在料上的真实位置：一块板展开时切成几段，段和段的花纹才接得上。"""
    n = np.cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0]); a = np.linalg.norm(n, axis=1); a = a / max(a.sum(), 1e-20); side = np.cross(n.sum(0), axis); m = np.linalg.norm(side)
    if m < 1e-12:
        return t
    along, across = c @ axis, c @ (side / m); across = across * (-1 if (across * (t[..., 1] - t[..., 1].mean())).sum() < 0 else 1)
    return t + [((q - t[..., i]).mean(1) * a).sum() for i, q in enumerate((along, across))]


def _islands(P, F, uv, grain):
    out = np.zeros((len(F), 3, 2)); ch = uvpack.charts(F, uv); pc = pieces(P, F)[F[:, 0]]; axes = {}
    for c in range(ch.max() + 1):
        i = np.flatnonzero(ch == c); f = F[i]; k = pc[i[0]]
        if k not in axes:
            axes[k] = np.asarray(grain, float) / np.linalg.norm(grain) if grain is not None else _long_axis(P[np.unique(F[pc == k])])
        e1, e2 = P[f[:, 1]] - P[f[:, 0]], P[f[:, 2]] - P[f[:, 0]]; t = _unsquash(e1, e2, uv[f]); d1, d2 = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]
        a3 = np.linalg.norm(np.cross(e1, e2), axis=1); a2 = np.abs(d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]); s = np.sqrt(max(a3.sum(), 1e-14) / max(a2.sum(), 1e-14))
        # 长向在每个面里的投影，换到 UV 里是哪个方向
        g11, g12, g22 = (e1 * e1).sum(1), (e1 * e2).sum(1), (e2 * e2).sum(1); b1, b2 = e1 @ axes[k], e2 @ axes[k]; det = np.maximum(g11 * g22 - g12 * g12, 1e-20)
        g = (((g22 * b1 - g12 * b2) / det)[:, None] * d1 + ((g11 * b2 - g12 * b1) / det)[:, None] * d2) * a3[:, None]; g = g.sum(0) * s / max(a3.sum(), 1e-14); n = np.hypot(*g)
        cs, sn = g / n if n > 0.25 else (1.0, 0.0)                   # 和长向垂直的端面没有方向可言，不转
        out[i] = _anchor((t @ np.array([[cs, -sn], [sn, cs]])) * s, P[f], axes[k])
    return out


def stretch(P, F, uv0):
    """面积加权的拉伸：1 是没有拉伸。检查用。"""
    e1, e2 = P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]; t = uv0[F]; d1, d2 = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]
    det = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]; ok = np.abs(det) > 1e-14; det = np.where(ok, det, 1.0)
    du = (e1 * d2[:, 1:] - e2 * d1[:, 1:]) / det[:, None]; dv = (e2 * d1[:, :1] - e1 * d2[:, :1]) / det[:, None]
    a, b, c = (du * du).sum(1), (du * dv).sum(1), (dv * dv).sum(1); m = (a + c) / 2; q = np.sqrt(np.maximum(((a - c) / 2) ** 2 + b * b, 0))
    return np.sqrt(np.maximum(m + q, 0)), np.sqrt(np.maximum(m - q, 0)), np.linalg.norm(np.cross(e1, e2), axis=1) * ok


FASTENER_NAME = re.compile(r"rivet|bolt|(^|_)rv(_|$)")


def is_fastener(part, radius, wanted=None):
    """radius 是摆好以后的真实半径。小的看形状就够；7 厘米以上的圆盘多半是箍、轴、轮毂，名字里写了铆钉、螺栓才算。"""
    return wanted if wanted is not None else radius <= 0.07 or bool(FASTENER_NAME.search(part))


def fasteners(V, F):
    """高模里的铆钉、螺栓：单独一块、圆盘形、不大。返回 [(中心, 半径, 轴)]，在网格坐标里。"""
    out = []; lab = pieces(V, F)
    for k in range(lab.max() + 1):
        p = V[lab == k]; lo, hi = p.min(0), p.max(0); e = hi - lo; o = np.argsort(e)
        if e[o[2]] <= 0.36 and e[o[1]] > 0.85 * e[o[2]] and 0.25 < e[o[0]] / e[o[2]] < 0.75:
            out.append(((lo + hi) / 2, (e[o[1]] + e[o[2]]) / 4, np.eye(3)[o[0]]))
    return out


ramp = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))


def near_fasteners(P, fas):
    """离最近铆钉根部多近：根部 1，到 2.5 倍半径降到 0；钉头顶上是 0，只有帽沿一圈黑。"""
    out = np.zeros(len(P))
    if not len(fas):
        return out
    C = np.array([f[0] for f in fas]); r = np.array([f[1] for f in fas]); A = np.array([f[2] for f in fas]); cls = np.round(np.log(r) / 0.12)
    for c in np.unique(cls):                                         # 大小差不多的一起查
        k = np.flatnonzero(cls == c); d, i = cKDTree(C[k]).query(P, distance_upper_bound=float(r[k].max()) * 2.5, workers=4); ok = np.isfinite(d); j = k[i[ok]]
        v = P[ok] - C[j]; h = (v * A[j]).sum(1); rad = np.linalg.norm(v - h[:, None] * A[j], axis=1) / r[j]
        out[ok] = np.maximum(out[ok], np.minimum(ramp(0.55, 0.95, rad), 1 - ramp(1.0, 2.5, d[ok] / r[j])))
    return out


def near_points(P, Q, full, zero):
    """离 Q 里最近的点多近：full 米以内 1，到 zero 米降到 0。"""
    if not len(Q):
        return np.zeros(len(P))
    d = cKDTree(Q).query(P, distance_upper_bound=zero, workers=4)[0]
    return np.where(np.isfinite(d), 1 - ramp(full, zero, np.minimum(d, zero)), 0.0)
