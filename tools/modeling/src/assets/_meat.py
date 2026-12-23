"""割下来的肉共用：从怪身上取现成部件，断面的雕刻和遮罩，小件的装配约定。
小件的约定：原点在着地面的正中，+Y 上，放地上就能用；socket_hold 是拿在手里时的掌心。"""
import numpy as np

from pipeline import glb, sculta
from pipeline.assemble import Asset, Place
from pipeline.xf import T

from ._soft import fbm, folds, ridge, sculpt_cached, sstep, worley

LIGHT = dict(sun=(-0.5, 0.75, 0.45), sun_col=(2.3, 2.2, 2.0), env=1.3, wet=0.4, exposure=1.35, bg=((0.27, 0.27, 0.25), (0.33, 0.33, 0.31)))
VIEW = dict(at=(0, 0.12, 0), dist=1.5, h=0.5, fov=26, r=0.4)


def borrow(asset, source, scripts, want):
    """取 source 那件资产的 Sculta 部件：{部件名: {"lo"/"hi": [出处, 编号, 网格, 矩阵]}}，直接并进自己的部件表。形体跟着原件走，不另抄一份。"""
    work = sculta.ROOT / f".cache/{asset}/from_{source}"; work.mkdir(parents=True, exist_ok=True); got = {}
    for stem in scripts:
        for q in ("lo", "hi"):
            meshes, nodes = glb.read_parts(sculta.run(sculta.SRC / source / f"{stem}.sculta", q, work))
            for n, mi, M in nodes:
                if n in want:
                    got.setdefault(n, {})[q] = [f"{source}/{stem}", mi, list(meshes[mi]), M]
    if lost := set(want) - set(got):
        raise KeyError(f"{source} 里没有部件 {lost}")
    return got


# ===== 断口 =====
def shape_r(P):
    """离断面中心多远，按截面形状算：0 正中，1 是外皮。"""
    x, y = P[:, 0] / 0.90, P[:, 2] / 0.86; return np.hypot(x, y) / (1 - 0.06 * np.maximum(0, -y))


def sculpt_cut(P, N):
    """断面（单位尺寸，+Y 朝外，+Z 是背）：外圈是烤焦起壳、豁开的皮，里面是煮熟的白肉——放射状的细丝，隔一两圈有一道浅沟，刀口斜着拖过去的痕；正中的神经索陷在空腔里，不在正中心。"""
    a = np.arctan2(P[:, 0], P[:, 2]); w = fbm(P * 1.7, 3, 11); w2 = fbm(P * 5.0, 2, 16); q = shape_r(P) + 0.09 * w; top = sstep(0.35, 0.75, N[:, 1]); cx, cz = P[:, 0] - 0.07, P[:, 2] - 0.05; c = np.hypot(cx, cz * 0.85) + 0.03 * w2
    out = lambda k, s: np.exp(-((q - k) / s) ** 2); fibre = fbm(np.c_[np.sin(a) * 9, np.cos(a) * 9, q * 1.6 + 0.8 * w], 3, 12); clump = folds(a * 21 / (2 * np.pi) + 1.6 * w + 0.5 * w2, 0.45); gap = sstep(-0.25, 0.25, fbm(P * 2.6 + 4.1, 2, 17))
    meat = sstep(0.93, 0.84, q) * sstep(0.20, 0.32, c)
    d = top * meat * (0.030 * fibre + 0.030 * clump * gap * sstep(0.34, 0.50, q) - 0.045 * out(0.60, 0.030) * gap - 0.050 * out(0.87, 0.028) + 0.050 * w + 0.010 * folds((P[:, 0] * 0.8 + P[:, 2] * 0.6) * 7 + 0.5 * w, 0.6))
    d += top * (-0.075 * np.exp(-((c - 0.150) / 0.055) ** 2) - 0.035 * sstep(0.12, 0.04, c) - 0.05 * sum(np.exp(-(np.hypot(P[:, 0] - x, P[:, 2] - z) / r) ** 2) for x, z, r in ((0.42, 0.14, 0.055), (-0.36, 0.02, 0.045), (0.02, 0.46, 0.050))))
    rim = sstep(0.88, 0.98, q); crust = worley(P * [4.2, 5.5, 4.2] + 0.8 * w2[:, None], 13); d += rim * (0.050 * sstep(0.0, 0.30, crust[:, 1]) - 0.040 + 0.055 * w2 - 0.080 * ridge(fbm(np.c_[np.sin(a) * 2.6, np.cos(a) * 2.6, P[:, 1] * 0.5], 2, 14), 0.12))
    return d, np.zeros(len(P))


def char(P, C):
    """king_cut 的遮罩：A 焦化，最外圈 1，往里 3 厘米左右退干净；B 薄处透光。"""
    w = fbm(P * 4.0, 3, 15); C = C.copy(); C[:, 3] = sstep(0.74, 0.93, shape_r(P) + 0.14 * w); C[:, 2] = 0.30; return C


def flesh_cut(asset, parts):
    """给用了 meat_cut 的部件 cut 雕上断面。"""
    sculpted(asset, parts, cut=(0.030, sculpt_cut))


def sculpted(asset, parts, **rules):
    """部件 = (高模边长 米, 雕刻函数)。"""
    for n, (h, fn) in rules.items():
        parts[n]["hi"][2][:] = sculpt_cached(asset, n, parts[n]["hi"][2], h, fn)


def thin(b):
    """薄膜：遮罩 B（透光）整件至少 b。"""
    def fn(P, C):
        C = C.copy(); C[:, 2] = np.maximum(C[:, 2], b); return C
    return fn


def settle(parts, *names, soft=0.012):
    """软东西搁在地上：低于地面的压平，越贴地越往外摊。只给直接按摆好的样子画的部件用。"""
    for n in names:
        for q in ("lo", "hi"):
            out = []
            for m, V, F, uv in parts[n][q][2]:
                y = V[:, 1]; flat = soft * np.logaddexp(0, y / soft); push = 1 + 1.2 * np.clip(flat - y, 0, 0.03); out.append((m, np.c_[V[:, 0] * push, flat, V[:, 2] * push], F, uv))
            parts[n][q][2][:] = out


def item(name, places, hold, **k):
    """一件小肉：静态，一套 512 的图。hold 是掌心离地多高。"""
    return Asset(name, [], places, layout={"meat": [np.eye(4)]}, sockets={"hold": (None, T(0, hold, 0))}, **(dict(res=512, cage=0.012, micro=0.012, lods=(0.45, 0.2, 0.1), lod_err=(0.003, 0.008, 0.02)) | k))


def put(part, M=None, **k):
    return Place(part, np.eye(4) if M is None else M, "meat", **(dict(group="meat") | k))


def shot(k, name, ref=None, box=None):
    """前后两个角度；有立绘就并排。"""
    m = k.model(name); v = k.Viewer(700, 560); v.set(**LIGHT); g = [(m, m.geometry(0), np.eye(4))]
    row = [v.render(g, np.array(e, float), np.array([0, 0.09, 0.0]), fov=24, shadow_r=0.6, shadow_at=(0, 0.1, 0)) for e in ((0.75, 0.75, 1.15), (-1.05, 0.55, -0.75))]
    if ref and (k.PORTRAITS / ref).exists():
        r = k.ref(ref, box, 700); row.insert(0, r if r.shape[0] >= 560 else np.pad(r, ((0, 560 - r.shape[0]), (0, 0), (0, 0))))
    out = row[0]
    for r in row[1:]:
        out = k.side(out, r)
    k.save(k.ROOT / f"review/{name}_vs_ref.jpg", out)
