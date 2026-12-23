"""整场摆在一起对效果图 05：做好的件都按灰模的位置放上，水按深浅混一层颜色代替。只给对照图用，不出资产。"""
import numpy as np

from pipeline.xf import T

from . import _ground as ground
from .crab_husk import SPOT
from .fords import GRATES, PITCH, WALK
from .standing_boiler import yard

WORLD = ("plaza_deck", "plaza_huts", "plaza_scrap", "gate_hut", "bridge_hut", "steam_main", "boardwalk")       # 本来就是世界坐标
UNDER = ("fords", "mud_bed", "shore_reeds")
KEYED = {"boiler_belly": "belly", "scald_dome": "dome", "round_deck": "dome", "cauldron_lid": "lid", "tin_shed": "shed"}   # 按灰模的键摆
WATER = (54, 60, 48)


def above(k):
    items = [(n, np.eye(4)) for n in WORLD] + [("crab_husk", SPOT), ("stone_bridge", T(0, 0, k.layout()["L"]["bridge"]["z"]))] + [(n, k.world(key)) for n, key in KEYED.items()]
    return items + [q for M, pipes in yard() for q in (("standing_boiler", M), (pipes, M))]


def load(k, items):
    seen = {}; out = []
    for n, X in items:
        if (k.ROOT / f"out/{n}/{n}.glb").exists():
            if n not in seen:
                m = k.model(n); seen[n] = (m, m.geometry(0))
            out.append((*seen[n], X))
    return out


def depth(x, z):
    """水底离水面多深，正数。"""
    y = ground.height(x, z)
    for cx, cz, r, top, _, _ in ground.MOUNDS:
        y = np.maximum(y, (top + 0.9) * (1 - ground.step(0, 1.15, np.hypot(x - cx, z - cz) / r)) - 0.9)
    for (cx, cz), turn, n, _ in GRATES:
        c, s = np.cos(np.radians(turn)), np.sin(np.radians(turn)); on = (np.abs((x - cx) * c - (z - cz) * s) < 1.5) & (np.abs((x - cx) * s + (z - cz) * c) < n * PITCH / 2); y = np.where(on, np.maximum(y, WALK), y)
    return np.maximum(-y, 0)


def picture(k, width=2720):
    """05 机位的 (效果图, 模型图)。"""
    r = k.ref("concept/05.jpg", w=width); eye, at, fov = k.cam(5); h, w = r.shape[:2]; v = k.Viewer(w, h, ss=1); top = load(k, above(k)); kw = dict(fov=fov, ground=False, shadow_r=60, shadow_at=(5, 0, -10))
    light = dict(sun=k.layout()["LIGHT"]["from"], sun_col=(1.9, 1.95, 1.85), env=1.0, wet=0.4)
    v.set(**light, bg=((0.12, 0.13, 0.10),) * 2); full = v.render(load(k, [(n, np.eye(4)) for n in UNDER]) + top, eye, at, **kw).astype(float)
    v.set(bg=((1, 0, 1),) * 2); mask = v.render(top, eye, at, **kw).astype(int); water = np.abs(mask - mask[2, 2]).sum(-1) < 12
    f = (at - eye) / np.linalg.norm(at - eye); s = np.cross(f, [0, 1, 0]); s /= np.linalg.norm(s); u = np.cross(s, f); q = h / 2 / np.tan(np.radians(fov) / 2)
    yy, xx = np.mgrid[0:h, 0:w]; d = f + s * ((xx - w / 2) / q)[..., None] - u * ((yy - h / 2) / q)[..., None]; t = -eye[1] / d[..., 1]
    a = ((1 - np.exp(-3.6 * depth(eye[0] + d[..., 0] * t, eye[2] + d[..., 2] * t))) * water)[..., None]
    return r, (full * (1 - a) + np.array(WATER) * a).clip(0, 255).astype(np.uint8)
