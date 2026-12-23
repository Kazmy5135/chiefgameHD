"""巴尔托手里的家什共用：握点和朝向的约定、缠绳、预览机位。
约定：原点在主手掌心，+Y 沿柄朝家什的头，+Z 是打出去、钩口张开的方向。"""
import numpy as np

from pipeline.assemble import Asset, Place

LIGHT = dict(sun=(0.45, 0.75, 0.55), sun_col=(2.4, 2.2, 1.9), env=1.1, wet=0.15, exposure=1.35, bg=((0.10, 0.12, 0.13), (0.16, 0.19, 0.20)))
VIEW = dict(at=(0, 0.1, 0), dist=2.0, h=0.4, fov=28, r=0.5, ground=False)


def wrapped(pitch, amp, along=1):
    """缠绳：一圈挨一圈的扁绳，绕 along 轴走螺旋，圈和圈之间压出一道窄沟。"""
    a, b = [i for i in range(3) if i != along]

    def fn(P, N):
        side = np.hypot(N[:, a], N[:, b]); turn = (P[:, along] / pitch + np.arctan2(P[:, a], P[:, b]) / (2 * np.pi)) % 1.0
        return side * amp * (np.sin(np.pi * turn) ** 0.45 - 0.6)
    fn.slack = None
    return fn


def tool(name, places, **k):
    """一件手持家什：静态，只有一个件，一套图集。"""
    return Asset(name, [], places, layout={"tool": [np.eye(4)]}, **(dict(res=1024, cage=0.006, micro=0.010, lods=(0.45, 0.2, 0.08), lod_err=(0.0015, 0.004, 0.010)) | k))


def put(names, M=None, **k):
    return [Place(n, np.eye(4) if M is None else M, "tool", **(dict(group="tool") | k)) for n in names]


def grip_size(geo, front, side):
    """握把前后、左右各多粗，量缠皮那段在原点以下的部分。给 measure 用。"""
    P = np.concatenate([g[0] for g in geo if "leather" in g[5]["name"]]); n = np.ptp(P[P[:, 1] < 0], 0); return {"握把粗（前后）": (n[2], front, 0.002), "握把粗（左右）": (n[0], side, 0.002)}


def side_by_side(k, name, box, eye, at, items=None, fov=20, w=900, roll=0.0):
    """char_barto.jpg 裁一块，和模型差不多的角度并排。roll：画面顺时针转多少度，图里的家什是横着、斜着拿的。"""
    import cv2
    r = k.ref("char_barto.jpg", box, w); n = max(r.shape[:2]); q = int(n * 1.45); v = k.Viewer(q, q); v.set(**LIGHT)
    if items is None:
        m = k.model(name); items = [(m, m.geometry(0), np.eye(4))]
    im = v.render(items, np.array(eye, float), np.array(at, float), fov=fov * 1.45, ground=False, shadow_r=0.8, shadow_at=tuple(at))
    im = cv2.warpAffine(np.ascontiguousarray(im), cv2.getRotationMatrix2D((q / 2, q / 2), -roll, 1), (q, q), borderMode=cv2.BORDER_REPLICATE); h, w = r.shape[:2]; y, x = (q - h) // 2, (q - w) // 2
    k.save(k.ROOT / f"review/{name}_vs_ref.jpg", k.side(r, im[y:y + h, x:x + w]))
