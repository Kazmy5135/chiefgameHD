"""木栈道：2 米一段的板段五种、木桩五种、铁箍、托梁，拼成灰模 L.walks 的七条。

layout 已经是世界坐标，整件放在世界原点就对；要另拼一条，用 span() 算出各段的位置。
"""
import random

import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R, T

from ._scald_scene import layout as blockout
from ._scald_scene import shot
from ._wear import wood, worn

BAY, WIDTH, PITCH = 2.0, 2.4, 4.0                              # 板段长、栈道宽、木桩间隔（灰模）
BAYS, PILES = "abcde", "abcde"
NO_PILE = ((6.96, 20.95), (6.15, 18.44), (18.38, 17.27), (12.43, -6.71))        # 正好立在人走的地方，不立桩：闸门棚口、栈道起头、广场入口、腌肉棚里
VIEW = dict(at=(3, 0.3, 4), dist=30, h=20, fov=36, r=20)
FRAMES = {"全": (1240, 940, 2720, 1530), "近": (1780, 1120, 2440, 1530), "岔口": (1500, 960, 2100, 1240)}


def compare(k, mode=0):
    return shot(k, "boardwalk", FRAMES, mode=mode)


def measure(geo):
    P = np.concatenate([g[0] for g in geo])
    return {"桩顶": (P[:, 1].max(), 1.1, 0.06), "桩底（含压低和歪斜）": (P[:, 1].min(), -0.96, 0.05)}


def span(a, b, rng, drop=0.0):
    """从 a 到 b 一条栈道：[(件名, 世界矩阵)]。drop 是整条压低多少，岔口处几条板面叠着时用来分出上下。"""
    d = np.subtract(b, a); n = int(np.ceil(np.hypot(*d) / BAY - 0.05)); base = T(a[0], -drop, a[1]) @ R("y", np.degrees(np.arctan2(*d))); out = []; last = ""
    for i in range(n):                                         # 板段：相邻不同种，随机掉头
        last = rng.choice([v for v in BAYS if v != last]); out.append((f"bay_{last}", base @ T(0, 0, (i + 0.5) * BAY) @ R("y", rng.choice((0, 180)))))
    for z in np.arange(1.0, np.hypot(*d), PITCH):              # 木桩：位置照灰模，转向、歪斜、高低各自一点
        out.append(("cross", base @ T(0, 0, z)))
        for s in (-1, 1):
            M = base @ T(s * (WIDTH / 2 + 0.12), rng.uniform(-0.03, 0.02), z) @ R("y", 90 * rng.randrange(4) + rng.uniform(-3, 3)) @ R("x", rng.uniform(-0.8, 0.8)); v = rng.choice(PILES)
            out.append((f"pile_{v}", M))
            if rng.random() < (0.9 if s > 0 else 0.4):       # 效果图里靠水那一侧（前进方向的左手）几乎根根有箍
                out.append(("band", M))
    return out


def make():
    pl = []

    def P(piece, names, **k):
        pl.extend(Place(n, bone=piece, **k) for n in names)

    for v in BAYS:
        P(f"bay_{v}", (f"bay_{v}",), group="deck", tex=1.2); P(f"bay_{v}", (f"stringer_{v}",), group="deck", tex=0.5, lod_max=2); P(f"bay_{v}", (f"bay_{v}_nail",), group="nail", tex=1.5, lod_max=0)
    for v in PILES:
        P(f"pile_{v}", (f"pile_{v}",), group="pile")
    P("band", ("pile_band",), group="band", tex=1.2, lod_max=2); P("band", ("pile_bolt",), group="band", tex=1.5, lod_max=1); P("cross", ("cross_beam",), group="cross", tex=0.5, lod_max=2)
    rng = random.Random(7); layout = {p.bone: [] for p in pl}; L = blockout()["L"]
    for i, (a, b) in enumerate([*L["walks"], L["plaza"]["walk"]]):
        for piece, M in span(a, b, rng, drop=(0, 0.024, 0.048, 0.070, 0, 0.024, 0.024)[i]):
            if piece[:4] in ("pile", "band") and any(np.hypot(M[0, 3] - x, M[2, 3] - z) < 0.05 for x, z in NO_PILE):
                continue
            layout[piece].append(M)
    wear = {f"bay_{v}": (0.020, wood("x", 10 * i, ends=1.2)) for i, v in enumerate(BAYS)} | {f"pile_{v}": (0.014, wood("y", 60 + 10 * i, ends=1.1)) for i, v in enumerate(PILES)}
    return Asset("boardwalk", [], pl, prepare=worn(wear), layout=layout, cage=0.025, micro=0.03, lods=(0.5, 0.25, 0.12), lod_err=(0.008, 0.02, 0.05))
