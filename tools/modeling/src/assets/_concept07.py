"""和效果图 07（小怪阵容）同比例并排。三只小怪共用；下划线开头，不算一件资产。"""
import numpy as np

from pipeline.places import CONCEPT
from pipeline.xf import S, T

REF = CONCEPT / "07.jpg"
PX = 302.0                       # 效果图里一米多少像素


def overrides(bones, local):
    """骨骼 -> 目标局部矩阵，换成预览要的「乘在静止局部矩阵右边」的写法。"""
    M = {b.name: b.M for b in bones}; rest = {b.name: np.linalg.inv(M[b.parent]) @ b.M if b.parent else b.M for b in bones}
    return {n: np.linalg.inv(rest[n]) @ m for n, m in local.items()}


def side_by_side(k, out, box, items, tilt=9.0, scale=2.0, **light):
    """box：效果图里截哪一块（像素）。items：[(模型, 网格, 世界矩阵)]，世界原点对着这块的正中，单位米。"""
    x0, y0, x1, y1 = box; im = k.cv2.cvtColor(k.cv2.imdecode(np.fromfile(REF, np.uint8), 1), k.cv2.COLOR_BGR2RGB)[y0:y1, x0:x1]
    w, h = int((x1 - x0) * scale), int((y1 - y0) * scale); im = k.cv2.resize(im, (w, h), interpolation=k.cv2.INTER_CUBIC); d = 9.0; t = np.radians(tilt)
    v = k.Viewer(w, h); v.set(**{**dict(sun=(-0.55, 0.75, 0.5), sun_col=(2.6, 2.5, 2.35), env=1.35, wet=0.12, exposure=1.35, bg=((0.49, 0.49, 0.46), (0.56, 0.56, 0.53))), **light})
    r = v.render(items, (0, d * np.sin(t), d * np.cos(t)), (0, 0, 0), fov=float(np.degrees(2 * np.arctan((y1 - y0) / PX / 2 / d))), ground=False, shadow_r=1.8)
    k.save(k.ROOT / f"review/{out}_vs_ref.jpg", np.concatenate([im, np.full((8, w, 3), 255, np.uint8), r], 0) if w > 1.5 * h else k.side(im, r))


def at(box, px, py, z=0.0):
    """效果图上的一点对应的世界位置。"""
    return T((px - (box[0] + box[2]) / 2) / PX, ((box[1] + box[3]) / 2 - py) / PX, z)


def sunk(g=0.5, crease=1.0, deep=None):
    """嵌在铁里的肉，给 Place.mask：不透光、不发红，整体压暗到 g；褶子沟里再乘 crease；deep=(局部 y 从, 到) 越往里越黑。"""
    def f(p, m):
        m = m.copy(); m[:, 1] *= g * np.interp(m[:, 0], [0.40, 0.52], [crease, 1.0]); m[:, 2:] = 0
        if deep:
            m[:, 1] *= np.interp(p[:, 1], sorted(deep), [0.12, 1.0])
        return m
    return f
