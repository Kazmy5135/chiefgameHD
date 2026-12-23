"""泥底：深处 -0.8 有起伏，水下路和铺石底下垫高，近处有露出水面的碎石泥丘，左下角一片泥岸。世界坐标，放原点。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R, S, T

from . import _ground as ground

BANK = T(3, 0, 40)
VIEW = dict(at=(3, 0, 10), dist=90, h=40, fov=40, r=40, ground=False)
up = lambda c, n: n[:, 1] > 0.2


def push(prims, fn):
    """把平网格按高度函数推起来，底面跟着走。"""
    return [(m, np.c_[V[:, 0], V[:, 1] + fn(V[:, 0], V[:, 2]), V[:, 2]].astype(V.dtype), F, uv) for m, V, F, uv in prims]


def top(prims, split):
    """高模只留朝上的面（留着底面，射线从边上漏过去会打到它，烘出黑块）；split 再一分四，Sculta 单件最多 20 万面，泥岸要更细。"""
    out = []
    for m, V, F, uv in prims:
        T = V[F]; F = F[np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0])[:, 1] > 0]
        if not split:
            out.append((m, V, F, None)); continue
        e = np.sort(F[:, [0, 1, 1, 2, 2, 0]].reshape(-1, 2), 1); q, i = np.unique(e, axis=0, return_inverse=True); i = i.reshape(-1, 3) + len(V)
        out.append((m, np.r_[V, V[q].mean(1)].astype(V.dtype), np.concatenate([np.c_[F[:, 0], i[:, 0], i[:, 2]], np.c_[i[:, 0], F[:, 1], i[:, 1]], np.c_[i[:, 2], i[:, 1], F[:, 2]], i]).astype(F.dtype), None))
    return out


def bed(x, z):
    """整片泥底；泥岸那块由细网格接管，这里压到它下面。"""
    sx, sz = np.abs(x - BANK[0, 3]) - 17, np.abs(z - BANK[2, 3]) - 7.8
    return ground.height(x, z) - 0.45 * (1 - ground.step(-1.5, 0.8, np.maximum(sx, sz)))


def shore(x, z):
    X, Z = x + BANK[0, 3], z + BANK[2, 3]; edge = np.maximum(np.abs(x) - 19.2, np.abs(z) - 9.8)
    return ground.height(X, Z) - 0.05 * ground.step(-0.4, 1.6, edge)


def mound(x, z):
    """半径 1 的泥丘放大到 5.2 米网格上：顶 1，边 0。"""
    a = np.arctan2(z, x); r = np.hypot(x, z) / (2.1 * (1 + 0.16 * np.sin(2 * a + 1) + 0.09 * np.sin(5 * a)))
    return (1 - ground.step(0, 1.15, r)) * (1 + 0.10 * ground.waves(x, z, 1.9, 9)) + 0.0


def prepare(parts):
    # 高模另加裂壳、小坑和疙瘩，低模网格粗，加了会起折
    lumps = lambda x, z: ground.rough(x, z, 0.8, 8, 4) + 0.45 * ground.rough(x, z, 0.21, 9, 3)
    above = lambda x, z: ground.step(-0.35, -0.05, ground.height(x, z))
    detail = {"bed": lambda x, z: 0.0, "mound": lambda x, z: 0.13 * lumps(x, z) + 0.8 * ground.crust(x + 3, z),
              "bank": lambda x, z: 0.10 * lumps(x, z) + (0.35 + 0.65 * above(x + BANK[0, 3], z + BANK[2, 3])) * (ground.crust(x + BANK[0, 3], z + BANK[2, 3]) + ground.pits(x, z))}
    for name, fn in (("bed", bed), ("bank", shore), ("mound", mound)):
        for q, k in (("lo", 0), ("hi", 1)):
            f, i, prims, L = parts[name][q]; parts[name][q] = (f, i, push(top(prims, name == "bank") if k else prims, lambda x, z: fn(x, z) + k * detail[name](x, z)), L)


def lean(y, x, z, d=0.25):
    """顺着地面坡度歪过去的朝向。"""
    n = np.array([y(x - d, z) - y(x + d, z), 2 * d, y(x, z - d) - y(x, z + d)]); return R("x", np.degrees(np.arctan2(n[2], n[1]))) @ R("z", -np.degrees(np.arctan2(n[0], n[1])))


def scatter(pl, rng):
    """泥岸上的碎块：裂壳带上最密，拖沟里没有；露出水面的才摆，贴着水线的不摆，免得水面在每块边上都起沫。"""
    y = lambda x, z: float(ground.height(np.array([x]), np.array([z]))[0]); put = lambda n, M, **k: pl.append(Place(n, T(-BANK[0, 3], 0, -BANK[2, 3]) @ M, "bank", group="stone", tex=0.4, **k))
    n = 0
    while n < 330:
        x, z = rng.uniform(-14, 21), rng.uniform(30.5, 48); h = y(x, z); thick = float(ground.dry(np.array([x]), np.array([z]))[0])
        if h < 0.03 or rng.uniform() > 0.12 + thick:
            continue
        n += 1; M = T(x, h, z) @ lean(y, x, z) @ R("y", rng.uniform(0, 360)); q = rng.uniform()
        if q < 0.50:
            put(f"crumbs_{'ab'[n % 2]}", M, lod_max=0)
        elif q < 0.80:
            put(f"shard_{'ab'[n % 2]}", M @ T(0, 0.02, 0) @ R("x", rng.uniform(-24, 24)) @ S(rng.uniform(0.45, 0.95)), lod_max=1)
        elif q < 0.90:
            put("gravel_a", M, near_y=0.0, lod_max=0)
        else:
            put(f"{'lump' if n % 3 else 'clod'}_{'ab'[n % 2]}", M @ S(0.05 + 0.10 * rng.uniform() ** 2), near_y=0.0 if n % 3 else None, lod_max=1)


def make():
    rng = np.random.default_rng(31); layout = {"bed": [np.eye(4)], "bank": [BANK]}
    pl = [Place("bed", bone="bed", group="bed", tex=0.10, keep=up), Place("bank", bone="bank", group="bank", tex=0.6, keep=up)]

    def stones(piece, n, spread, y, big):
        for k in range(n):
            q = spread * np.sqrt(rng.uniform(0, 1)); b = rng.uniform(0, 2 * np.pi); size = big * rng.uniform(0.34, 1) ** 1.9 * (0.55 if k % 3 == 0 else 1); x, z = q * np.cos(b), q * np.sin(b)
            pl.append(Place(f"{'clod' if k % 3 == 0 else 'lump'}_{'ab'[k % 2]}", T(x, y(x, z) + size * 0.02, z) @ R("y", rng.uniform(0, 360)) @ R("x", rng.uniform(-30, 30)) @ S(size, size * 0.72, size), piece, group="stone", tex=0.4, near_y=0.0, lod_max=2 if size > 0.10 else 0))
    for i, (x, z, r, top, turn, dense) in enumerate(ground.MOUNDS):
        piece = f"mound_{i + 1}"; low = ground.height(np.array([x]), np.array([z]))[0] - 0.12; k = r / 2.1; h = top - low
        layout[piece] = [T(x, low, z) @ R("y", turn)]; pl.append(Place("mound", S(k, h, k), piece, group=piece, tex=0.6, keep=up))
        stones(piece, int(80 * dense * min(r / 2, 1.4)), r * 1.05, lambda a, b: h * float(mound(np.array([a / k]), np.array([b / k]))[0]), 0.24)
        for k in range(int(17 * dense)):                             # 丘脚一圈碎石
            q = r * rng.uniform(0.25, 0.95); b = rng.uniform(0, 2 * np.pi); a_, b_ = q * np.cos(b), q * np.sin(b); spot = lambda u, v: h * float(mound(np.array([u / (r / 2.1)]), np.array([v / (r / 2.1)]))[0])
            pl.append(Place("gravel_a" if k % 3 else "crumbs_a", T(a_, spot(a_, b_), b_) @ lean(spot, a_, b_) @ R("y", rng.uniform(0, 360)), piece, group="stone", tex=0.4, near_y=0.0 if k % 3 else None, lod_max=0))
    scatter(pl, rng)
    return Asset("mud_bed", [], pl, prepare=prepare, layout=layout, cage=0.14, micro=0.08, lods=(0.5, 0.25, 0.12), lod_err=(0.015, 0.03, 0.05))


def measure(geo):
    P = np.concatenate([q[0] for q in geo]); g = lambda x0, x1, z0, z1: P[(P[:, 0] > x0) & (P[:, 0] < x1) & (P[:, 2] > z0) & (P[:, 2] < z1)][:, 1]
    return {"深处的底": (np.median(g(-40, -10, -30, 10)), -0.8, 0.1), "大穹顶到岔口不冒头": (g(-8, 12, -34, 4).max(), -0.55, 0.25), "格栅路底下": (g(1, 7, -54, -42).max(), -0.6, 0.35), "泥岸露出水面": (g(-10, 16, 34, 46).max(), 0.2, 0.08)}


def compare(k):
    """05 机位：整场一张，水下石板路、泥岸各一张近的。"""
    from ._yard import picture
    r, im = picture(k); k.save(k.ROOT / "review/yard_vs_ref.jpg", k.side(r, im))
    for name, x0, y0, x1, y1 in (("fords", 1230, 810, 1900, 1180), ("mud_bed", 420, 1110, 1480, 1530), ("crab_husk", 1380, 280, 1800, 560)):
        b = (slice(y0, y1), slice(x0, x1)); k.save(k.ROOT / f"review/{name}_vs_ref.jpg", k.side(r[b], im[b]))
