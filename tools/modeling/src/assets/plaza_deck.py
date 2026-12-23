"""废锅炉广场的铆接铁板台面：24 x 24 米，板面离水 0.5，四角各一只地漏，四边裙板插进水里。世界坐标，尺寸照灰模 L.plaza。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R, T

from ._scald_scene import layout

CELL = 4.0
TONES = 4
TONE = {f"plate_{p}{t}": (5 * (3 * t + i) % 12 + 0.5) / 12 for t in range(TONES) for i, p in enumerate("abc")} | {"plate_drain0": 0.30, "plate_drain1": 0.62}      # 每件的明暗：0 灰蓝少锈，1 锈褐多锈，铺匀
VIEW = dict(at=(30, 0, 16), dist=40, h=22, fov=38, r=17, ground=False)


def make():
    L = layout()["L"]["plaza"]; mid = T(L["x"], L["y"], L["z"]); n = round(L["s"] / CELL); rng = np.random.default_rng(8); pl = []
    at = lambda i, j: mid @ T((i - (n - 1) / 2) * CELL, 0, (j - (n - 1) / 2) * CELL)

    def P(piece, names, M=np.eye(4), **k):
        pl.extend(Place(p, M, piece, **({"group": "deck"} | k)) for p in names)
    # 每种板面分 TONES 件：形体和贴图共用，每件一个明暗，材质按它变深浅和锈量
    for t in range(TONES):
        for p in "abc":
            P(f"plate_{p}{t}", (f"plate_{p}",), tone=TONE[f"plate_{p}{t}"]); P(f"plate_{p}{t}", ("plate_rivet",), tex=1.5, lod_max=2)
    for t in range(2):
        P(f"plate_drain{t}", ("plate_drain",), tone=TONE[f"plate_drain{t}"]); P(f"plate_drain{t}", ("drain_frame", "drain_well")); P(f"plate_drain{t}", ("plate_rivet",), tex=1.5, lod_max=2)
    P("drain", ("drain_grate",), tex=1.5)
    P("skirt", ("skirt",), near_y=0.0); P("skirt", ("skirt_cap",)); P("skirt", ("skirt_rib",), lod_max=2); P("skirt", ("skirt_rivet",), tex=1.4, lod_max=1); P("leg", ("leg",), tex=0.3, lod_max=1); P("under", ("under",), tex=0.02, group="under")
    corners = [at(i, j) for i in (0, n - 1) for j in (0, n - 1)]; out = {k: [] for k in ("skirt", "leg")} | {f"plate_drain{t}": [corners[t], corners[3 - t]] for t in range(2)} | {"drain": corners}
    put = {(0, 0): "plate_drain0", (0, n - 1): "plate_drain1", (n - 1, 0): "plate_drain1", (n - 1, n - 1): "plate_drain0"}; plain = [k for k in TONE if "drain" not in k]
    for i, j in ((i, j) for i in range(n) for j in range(n)):
        if (i, j) in put:
            continue
        # 挑用得最少的那件；周围八块不重样，紧挨着的四块明暗差得开
        near = {put.get((i + a, j + b)) for a in (-1, 0, 1) for b in (-1, 0, 1)}; beside = [TONE[put[q]] for q in ((i - 1, j), (i + 1, j), (i, j - 1), (i, j + 1)) if q in put]; used = list(put.values())
        put[i, j] = k = min((q for q in plain if q not in near), key=lambda q: used.count(q) + 9 * any(abs(TONE[q] - v) < 0.2 for v in beside) + rng.uniform(0, 0.9))
        out.setdefault(k, []).append(at(i, j) @ T(0, rng.uniform(-0.010, 0.008), 0) @ R("x", rng.uniform(-0.18, 0.18)) @ R("z", rng.uniform(-0.18, 0.18)) @ R("y", 90 * rng.integers(4)))
    for s in range(4):
        out["skirt"] += [mid @ R("y", 90 * s) @ T((i - (n - 1) / 2) * CELL, 0, L["s"] / 2) for i in range(n)]
    out["leg"] = [mid @ T(x, 0, z) for x in (-8, 0, 8) for z in (-8, 0, 8)]; out["under"] = [mid @ T(0, -0.17, 0)]
    sockets = {f"drain_{i + 1}": (None, M) for i, M in enumerate(corners)}
    return Asset("plaza_deck", [], pl, layout=out, sockets=sockets, cage=0.03, micro=0.05, lods=(0.5, 0.25, 0.12), lod_err=(0.006, 0.015, 0.04))


def measure(geo):
    P = np.concatenate([q[0] for q in geo]); top = P[(P[:, 1] > 0.47) & (P[:, 1] < 0.53)]
    return {"板面离水": (np.median(top[:, 1]), 0.5, 0.012), "东西宽": (np.ptp(P[:, 0]), 24.15, 0.08), "南北宽": (np.ptp(P[:, 2]), 24.15, 0.08), "裙板插到": (P[:, 1].min(), -0.55, 0.08)}


def compare(k):
    """机位 5 的右下角：闸门棚、栈道、广场和三间棚。"""
    names = [n for n in ("plaza_deck", "plaza_huts", "plaza_scrap", "gate_hut", "boardwalk", "fords", "mud_bed") if (k.ROOT / f"out/{n}/{n}.glb").exists()]
    eye, at, fov = k.cam(5); r = k.ref("concept/05.jpg", w=2720); v = k.Viewer(2720, 1530, ss=1); ms = [k.model(n) for n in names]
    v.set(sun=layout()["LIGHT"]["from"], sun_col=(1.9, 1.95, 1.85), env=1.0, wet=0.5, bg=((0.20, 0.22, 0.17), (0.20, 0.22, 0.17)))
    im = v.render([(m, m.geometry(0), np.eye(4)) for m in ms], eye, at, fov=fov, ground=False, shadow_r=24, shadow_at=(22, 1, 16)); b = (slice(960, 1530), slice(1000, 2200))
    k.save(k.ROOT / "review/plaza_vs_ref.jpg", k.side(r[b], im[b]))
