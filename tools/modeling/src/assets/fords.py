"""浅水路：三段水下铁格栅、壳底下的花纹铁板、两个桥拱前后的石滩、广场边水下的乱石铺地。世界坐标，放原点。
走的面都在 -0.12，照场景里的 Walkable；乱石铺地更深，只是看的。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R, S, T

from . import _ground as ground

WALK = -0.12
PITCH = 3.28
GRATES = [((18.0, -0.5), 12.529, 3, "aba"), ((5.85, -43.75), 32.074, 3, "bab"), ((1.55, -52.8), 20.225, 3, "aab")]        # 中点、转几度、几块、每块哪种
# 铺石 4 x 4 一块：中心 x、z、哪种、转几个直角、压低多少
SHOAL = [(-26 + 4 * i, -56 + 4 * j) for j in range(3) for i in range(5)] + [(x, z) for x in (-26, -22, -18, -14) for z in (-64, -60)] + [(x, z) for x in (-6, -2, 2, 6) for z in (-64, -60)]
# 水下的乱石路，照 05：x、z、转几度、面高、哪种
LOOSE = [(10.6, 0.4, 12, -0.34, "loose_b"), (11.5, 4.3, 12, -0.29, "c"), (7.6, 5.2, 12, -0.40, "loose_b"), (12.3, 8.2, 12, -0.28, "b"), (8.4, 9.0, 12, -0.36, "loose_a"), (16.2, 11.4, 12, -0.36, "loose_a"), (13.0, 12.1, 12, -0.33, "loose_a"), (13.6, 21.4, 30, -0.36, "loose_b"), (26.4, -20.6, 50, -0.30, "loose_a"), (23.2, -23.0, 50, -0.36, "loose_b")]
GAPS = {"a": (4,), "b": (1, 15), "c": (7, 8, 9), "loose_a": (0, 1, 2, 6, 8, 10, 15), "loose_b": (0, 1, 2, 3, 5, 6, 7, 12)}      # 每种铺石缺哪几格，和 stones.sculta 的编号一致
VIEW = dict(at=(3.5, 0, -47), dist=22, h=9, fov=38, r=10, ground=False)


def fill(piece, kind, M, rng):
    """缺了石板的格子填碎石和泥块，石板四角相接的缝里再塞几小撮；都落在泥面上。"""
    spots = [(n // 4 - 1.5, 1.5 - n % 4, rng.uniform(0.8, 1.1)) for n in GAPS[kind]] + [(i, j, rng.uniform(0.35, 0.55)) for i in (-1, 0, 1) for j in (-1, 0, 1) if rng.uniform() < 0.2]
    for u, v, size in spots:
        x, _, z, _ = M @ (u + rng.uniform(-0.12, 0.12), 0, v + rng.uniform(-0.12, 0.12), 1); y = float(ground.height(np.array([x]), np.array([z]))[0]); at = T(x, max(y, M[1, 3] - 0.16), z) @ R("y", rng.uniform(0, 360))
        yield Place(str(rng.choice(["gravel_a", "gravel_b", "crumbs_a"])), at @ S(size), piece, group="rubble", tex=0.5, near_y=0.0, lod_max=0)
        if size > 0.95:
            yield Place("lump_a", at @ T(0.2, 0.01, 0.1) @ S(0.13, 0.09, 0.13), piece, group="rubble", tex=0.5, near_y=0.0, lod_max=1)


def make():
    pl = []; rng = np.random.default_rng(4); layout = {k: [] for k in ("panel_a", "panel_b", "disc")}
    for v in "ab":
        P = lambda n, M=np.eye(4), **k: pl.append(Place(n, M, f"panel_{v}", **({"group": f"panel_{v}", "near_y": None} | k)))
        P("grate_frame", tex=1.2); P("grate_long"); P("grate_cross" if v == "a" else "grate_cross_b"); P("grate_joist", tex=0.7, lod_max=1)
        if v == "b":
            P("grate_patch", T(0.35, 0.004, -0.5) @ R("y", 14), tex=1.4)
        for sx in (-1, 1):
            for sz in (-1, 1):
                P("grate_leg", T(sx * 1.32, 0, sz * 1.15), tex=0.5, lod_max=1); P("grate_bolt", T(sx * 1.435, 0, sz * 1.56), tex=1.5, lod_max=0); P("grate_bolt", T(sx * 1.435, 0, sz * 0.40), tex=1.5, lod_max=0)
    pl += [Place("ford_disc", bone="disc", group="disc"), Place("ford_check", bone="disc", group="disc", lod_max=0)]
    for a in (55, 80, 100, 128, 235, 262, 285, 305):                  # 蟹壳两侧墙根积的碎石，留出中间走的路
        pl.append(Place("gravel_a" if a % 2 else "crumbs_a", R("y", a + rng.uniform(-6, 6)) @ T(0, 0.045, 1.36) @ R("y", rng.uniform(0, 360)) @ S(rng.uniform(0.35, 0.6)), "disc", group="rubble", tex=0.5, near_y=None, lod_max=0))
    for (x, z), turn, n, kinds in GRATES:
        for i, v in enumerate(kinds):
            layout[f"panel_{v}"].append(T(x, WALK, z) @ R("y", turn) @ T(0, rng.uniform(-0.012, 0.004), (i - (n - 1) / 2) * PITCH) @ R("z", rng.uniform(-0.5, 0.5)) @ R("x", rng.uniform(-0.3, 0.3)))
    layout["disc"] = [T(3.5, WALK, -47.5) @ R("y", 26)]
    # 石头按片合成一件，少几十次绘制；同一种石板共用一份贴图
    def pave(kind, piece, M):
        k = dict(bone=piece, group=kind, near_y=0.0); layout[piece] = [np.eye(4)]
        pl.extend([Place(f"pave_{kind}", M, tex=0.5, keep=lambda c, n: (n[:, 1] > -0.3) & (c[:, 1] > M[1, 3] - 0.21), lod_max=1, **k), Place(f"pave_{kind}_far", M, tex=0.15, keep=lambda c, n: n[:, 1] > 0.8, lod_min=2, **k), *fill(piece, kind, M, rng)])
    for x, z in SHOAL:
        pave(rng.choice(list("aabbc")), "shoal" if x < -10 else "shoal_zero", T(x, WALK + rng.uniform(-0.01, 0.015), z) @ R("y", 90 * rng.integers(4)))
    for x, z, turn, y, kind in LOOSE:
        pave(kind, "trail" if x < 20 else "trail_far", T(x, y, z) @ R("y", turn + 90 * rng.integers(4)) @ R("x", rng.uniform(-1.5, 1.5)))
    sockets = {f"vent_{k + 1}": (None, layout[p][i] @ T(0.3, 0, 0.2)) for k, (p, i) in enumerate((("panel_b", 1), ("panel_a", 2), ("panel_b", 2), ("panel_a", 3), ("panel_a", 4), ("panel_b", 3)))}
    return Asset("fords", [], pl, layout=layout, sockets=sockets, cage=0.07, micro=0.04, lods=(0.6, 0.35, 0.2), lod_err=(0.004, 0.012, 0.04))


def measure(geo):
    P = np.concatenate([q[0] for q in geo]); g = lambda x, z, r: P[np.hypot(P[:, 0] - x, P[:, 2] - z) < r][:, 1]
    return {"格栅面": (np.percentile(g(5.85, -43.75, 1.4), 98), -0.12, 0.035), "壳底铁板": (g(3.5, -47.5, 0.9).max(), -0.085, 0.02), "石滩面": (np.percentile(g(-18, -52, 5), 90), -0.12, 0.04), "都不冒出水面": (P[:, 1].max(), -0.06, 0.045)}
