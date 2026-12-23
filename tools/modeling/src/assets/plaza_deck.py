"""废锅炉广场的铆接铁板台面：24 x 24 米，板面离水 0.5，四角各一只地漏，四边裙板插进水里。世界坐标，尺寸照灰模 L.plaza。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R, T

from ._scald_scene import layout

CELL = 4.0
VIEW = dict(at=(30, 0, 16), dist=40, h=22, fov=38, r=17, ground=False)


def make():
    L = layout()["L"]["plaza"]; mid = T(L["x"], L["y"], L["z"]); n = round(L["s"] / CELL); rng = np.random.default_rng(8); pl = []
    at = lambda i, j: mid @ T((i - (n - 1) / 2) * CELL, 0, (j - (n - 1) / 2) * CELL)

    def P(piece, names, M=np.eye(4), **k):
        pl.extend(Place(p, M, piece, **({"group": "deck"} | k)) for p in names)
    P("plate_a", ("plate_a",)); P("plate_b", ("plate_b",)); P("plate_c", ("plate_c",)); P("plate_drain", ("plate_drain", "drain_frame", "drain_well"))
    for p in "abc":
        P(f"plate_{p}", ("plate_rivet",), tex=1.5, lod_max=2)
    P("plate_drain", ("plate_rivet",), tex=1.5, lod_max=2); P("drain", ("drain_grate",), tex=1.5)
    P("skirt", ("skirt",), near_y=0.0); P("skirt", ("skirt_cap",)); P("skirt", ("skirt_rib",), lod_max=2); P("skirt", ("skirt_rivet",), tex=1.4, lod_max=1); P("leg", ("leg",), tex=0.3, lod_max=1); P("under", ("under",), tex=0.02, group="under")
    out = {k: [] for k in ("plate_a", "plate_b", "plate_c", "plate_drain", "drain", "skirt", "leg")}; corners = [at(i, j) for i in (0, n - 1) for j in (0, n - 1)]
    out["plate_drain"] = corners; out["drain"] = corners; last = ""
    for i in range(n):
        for j in range(n):
            if {i, j} <= {0, n - 1}:
                continue
            last = rng.choice([q for q in "abc" if q != last]); out[f"plate_{last}"].append(at(i, j) @ T(0, rng.uniform(-0.006, 0.004), 0) @ R("y", 90 * rng.integers(4)))
    for s in range(4):
        out["skirt"] += [mid @ R("y", 90 * s) @ T((i - (n - 1) / 2) * CELL, 0, L["s"] / 2) for i in range(n)]
    out["leg"] = [mid @ T(x, 0, z) for x in (-8, 0, 8) for z in (-8, 0, 8)]; out["under"] = [mid @ T(0, -0.09, 0)]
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
