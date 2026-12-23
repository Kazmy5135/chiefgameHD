"""立式锅炉的炉身，五座共用；外面的管子是另外三件 boiler_pipes_a / b / c。原点在炉子正中的水面，炉口朝 +Z，尺寸照灰模 P.boiler。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R, S, T

HOOPS = (2.2, 5.2, 8.4)
TIERS = (("low", 0.95, 1.25), ("ab", 2.2, 3.1), ("ab", 5.2, 3.1))    # 三层铜板：哪种、从哪起、料原来多高。接缝藏在箍底下
DOOR = 3.6
PIPES = ("a", "b", "c", "a", "b")                                  # 灰模 L.boilers 五座依次配哪套管子
TURN = (0.5, 0.1, -0.1, -0.3, -0.4)                                 # 五座各转多少弧度，照灰模
VIEW = dict(at=(0, 6.5, 0), dist=40, h=6, fov=26, r=9)

outside = lambda c, n: n[:, 0] * c[:, 0] + n[:, 2] * c[:, 2] > -0.05 * np.hypot(c[:, 0], c[:, 2])      # 不要朝炉膛里的面


def yard():
    """五座锅炉在世界里的位置：[(矩阵, 管子资产名)]。"""
    from ._scald_scene import layout
    return [(T(x, 0, z) @ R("y", np.degrees(a)), f"boiler_pipes_{v}") for (x, z), a, v in zip(layout()["L"]["boilers"], TURN, PIPES)]


def make():
    pl = []

    def P(names, M=np.eye(4), **k):
        k = dict(group="body", atlas="parts") | k; pl.extend(Place(n, M, "body", **k) for n in names)
    for i in range(6):
        turn = R("y", 60 * i)
        for t, ((kind, y0, h), y1) in enumerate(zip(TIERS, HOOPS)):
            if t == 1 and i == 0:
                continue                                            # 正面那块要给炉口开洞
            P((f"panel_{kind if t == 0 else kind[(i + t) % 2]}",), turn @ T(0, y0, 0) @ S(1, (y1 - y0) / h, 1), atlas="skin", keep=outside)
        P((f"gore_{'ab'[i % 2]}",), turn, atlas="skin", keep=lambda c, n: n[:, 1] + outside(c, n) > 0.5)
        P(("base",), turn, keep=outside)
        for y in HOOPS:
            P(("hoop",), turn @ T(0, y, 0)); P(("hoop_rivet",), turn @ T(0, y, 0), tex=1.5, lod_max=2)
    P(("panel_door",), T(0, HOOPS[0], 0), atlas="skin", keep=outside)
    P(("stack", "stack_lip", "stack_band"), atlas="skin"); P(("stack_plug",), tex=0.4); P(("stack_rivet",), tex=1.5, lod_max=1)
    door = T(0, DOOR, 2.8); P(("door_ring", "door_hinge", "door_latch"), door, tex=1.5); P(("door_bar",), door, tex=1.5); P(("door_glow",), door, group="glow", tex=0.4)
    sockets = {"chimney": (None, T(0, 14.46, 0)), "furnace": (None, T(0, DOOR, 3.25))}
    sockets |= {f"rivet_gap_{3 * i + j + 1}": (None, R("y", 45 * i + 15) @ T(0, y, 2.93)) for i in range(5) for j, y in enumerate(HOOPS)}
    return Asset("standing_boiler", [], pl, layout={"body": [np.eye(4)]}, sockets=sockets, cage=0.04, micro=0.05, lods=(0.5, 0.25, 0.12), lod_err=(0.01, 0.025, 0.06))


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); r = np.hypot(P[:, 0], P[:, 2]); top = P[:, 1] > 14.2
    return {"烟囱顶": (P[:, 1].max(), 14.46, 0.03), "烟囱口外径": (2 * r[top].max(), 2.06, 0.03), "炉身半径": (np.median(r[(np.abs(P[:, 1] - 6.8) < 1.4)]), 2.82, 0.05), "底座半径": (r[P[:, 1] < 0].max(), 3.42, 0.04), "炉口高": (DOOR, 3.6, 0.01)}


LIGHT = dict(sun=(0.62, 0.50, 0.60), sun_col=(2.1, 2.1, 2.0), env=1.0, wet=0.35, exposure=1.3, bg=((0.55, 0.55, 0.54), (0.55, 0.55, 0.54)))


def compare(k):
    """效果图 06 是单件图，没有机位；按图里的透视摆一个差不多的。"""
    import cv2
    r = k.ref("concept/06.jpg", w=2720)[140:720, 1800:2160]; h, w = 1450, 900; r = cv2.resize(r, (w, h)); v = k.Viewer(w, h); v.set(**LIGHT); rows = [r]
    for p in "bac":
        items = [(k.model(n), R("y", -10)) for n in ("standing_boiler", f"boiler_pipes_{p}")]
        rows.append(v.render([(m, m.geometry(0), X) for m, X in items], np.array([0, 13.0, 38.0]), np.array([0.25, 6.3, 0]), fov=25.5, ground=False, shadow_r=12, shadow_at=(0, 6, 0)))
    k.save(k.ROOT / "review/standing_boiler_vs_ref.jpg", np.concatenate(rows, 1))
