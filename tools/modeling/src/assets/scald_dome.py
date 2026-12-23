"""赤铜大穹顶（不含木台，木台在 round_deck）。尺寸照灰模 L.dome，长相照效果图 01。原点在轴线与水面的交点，0 度方位是 +Z。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R, T, bone_frame

from ._scald_scene import LAMP_TOP, shot, world
from ._wear import hammered, worn

DECK = 0.5
COL_R, COL_TOP = 8.65, (7.9, 6.0)                              # 柱脚离轴线；灰模里柱子另一头的（半径，高）
LEAN = np.degrees(np.arctan2(COL_R - COL_TOP[0], COL_TOP[1] - DECK))
COLS = [75.6 - 45 * i for i in range(8)]
LAMPS = [90 - np.degrees((i + 0.5) / 6 * 2 * np.pi + 0.3) for i in range(6)]
DOOR = np.degrees(0.42)
SEAMS = [-13, 77, 167, 257]                                    # 炉筒竖缝：第一条照效果图，在炉门左边
PORTS = [180, 270]                                             # 过路管的管口 P4、P5
HANG_R, HANG_Y = 6.4, 5.3
VIEW = dict(at=(0, 5.0, 0), dist=34, h=8, fov=30, r=13)

at = lambda deg, r=0.0, y=0.0: R("y", deg) @ T(0, y, r)
FRAMES = {"整座": (20, 170, 1620, 1130), "檐口": (20, 540, 700, 760), "炉门": (560, 640, 1180, 1120), "右柱": (1050, 580, 1620, 1080), "顶": (550, 170, 1200, 660)}


def lamps():
    """六盏琥珀灯的原点。"""
    return [at(c, 7.0, 3.75) for c in LAMPS]


def compare(k, mode=0):
    lamp = world("dome") @ at(LAMPS[4], 7.0, 3.7)
    return shot(k, "scald_dome", FRAMES, mode=mode, lamp=lamp[:3, 3], lamp_col=(30, 15.5, 5.0))


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); rr = np.hypot(P[:, 0], P[:, 2]); low = P[(rr > 9.0) & (rr < 9.9)]
    return {"半径（含圆管）": (rr[P[:, 1] < 5].max(), 9.90, 0.06), "檐口下沿": (low[low[:, 1] > 4][:, 1].min(), 4.29, 0.04), "顶高": (P[:, 1].max(), 11.05, 0.05), "柱脚": (P[:, 1].min(), DECK, 0.03)}


def make():
    pl = []

    def P(piece, names, M=np.eye(4), group="bld", **k):
        pl.extend(Place(n, M, piece, group=group, **k) for n in names)

    # 穹顶：下半块板有两种坑法，隔瓣轮换；贴图各一份
    for v, piece in enumerate(("petal_a", "petal_b")):
        P(piece, (f"dome_low_{'ab'[v]}",), atlas="dome"); P(piece, ("dome_high",), atlas="dome", variant=v)
        P(piece, ("dome_strap",), atlas="dome", tex=1.2); P(piece, ("dome_rivet",), atlas="dome", tex=1.6, lod_max=1)
        P(f"eave_{'ab'[v]}", ("eave",), atlas="dome", variant=v, tex=1.2); P(f"eave_{'ab'[v]}", ("eave_pipe",), atlas="dome", tex=0.8); P(f"eave_{'ab'[v]}", ("eave_rivet",), atlas="dome", tex=1.6, lod_max=2)
        P(f"drum_{'ab'[v]}", (f"drum_wall_{'ab'[v]}", "drum_skirt"), atlas="parts"); P(f"drum_{'ab'[v]}", ("skirt_rivet",), atlas="parts", tex=1.6, lod_max=0); P(f"drum_{'ab'[v]}", ("drum_roof",), atlas="parts", tex=0.4)
    P("cap", ("cap_neck", "cap_lid"), atlas="parts", tex=0.8)
    # 柱子：底板放平，柱身往里倒；角撑从柱子 3.2 米高处顶到内圈梁
    lean = R("x", -LEAN); P("column", ("col_base",), atlas="parts"); P("column", ("col_out", "col_in", "col_core"), T(0, 0.12, 0) @ lean, atlas="parts")
    a, b = np.array([0, 3.2 - DECK, 8.30 - COL_R]), np.array([0, 5.62 - DECK, 6.36 - COL_R])
    P("column", ("brace_core", "brace_out", "brace_in"), bone_frame(a, b, (0, 0.6, 0.8)) @ np.diag([1, np.linalg.norm(b - a), 1, 1.0]), atlas="parts")
    P("hoop", ("hoop_web", "hoop_top", "hoop_bot"), atlas="parts", tex=0.7); P("hoop", ("hoop_eye",), atlas="parts", lod_max=1)
    P("lamp_arm", ("lamp_rod", "lamp_arm"), group="add", atlas="parts"); P("lamp_arm", ("lamp_arm_nut",), group="add", atlas="parts", lod_max=0)
    # 炉门、管口、竖缝只在某几处，墙却是重复用的：分到另一个遮蔽组，免得影子印到每一段墙上
    P("seam", ("drum_seam",), group="add", atlas="parts"); P("seam", ("seam_rivet",), group="add", atlas="parts", tex=1.6, lod_max=1); P("drum_rivets", ("drum_rivet",), group="add", atlas="parts", tex=1.6, lod_max=2)
    P("door", ("door_ring", "door_bar", "door_sleeve", "door_hinge", "door_latch"), group="add", atlas="parts", tex=1.6); P("door", ("door_bolt",), group="add", atlas="parts", tex=1.8, lod_max=1); P("door", ("door_glow",), group="glow", atlas="parts", tex=0.7)
    P("port", ("port", "port_back"), group="add", atlas="parts", tex=1.4); P("port", ("port_bolt",), group="add", atlas="parts", tex=1.4, lod_max=0)

    layout = {"petal_a": [at(60 * i + 15) for i in range(6)], "petal_b": [at(60 * i + 45) for i in range(6)], "eave_a": [at(72 * i + 4.5) for i in range(5)], "eave_b": [at(72 * i + 40.5) for i in range(5)],
              "drum_a": [at(90 * i + 9.5) for i in range(4)], "drum_b": [at(90 * i + 54.5) for i in range(4)], "cap": [at(0)], "column": [at(c, COL_R, DECK) for c in COLS], "hoop": [at(c) for c in COLS],
              "lamp_arm": [M @ T(0, LAMP_TOP, 0) for M in lamps()], "seam": [at(c) for c in SEAMS], "drum_rivets": [at(0)], "door": [at(DOOR, 3.60, 2.0)], "port": [at(c, 3.62, 1.0) for c in PORTS]}
    sock = lambda name, ms: {f"{name}_{i + 1}": (None, m) for i, m in enumerate(ms)}
    sockets = sock("lamp", lamps()) | sock("hanger", [at(c, HANG_R, HANG_Y) for c in COLS]) | sock("port", [at(c, 3.87, 1.0) for c in PORTS]) | sock("drip", [at(22.5 * i, 9.7, 4.30) for i in range(16)]) | {"fire": (None, at(DOOR, 4.7, 2.0)), "steam": (None, T(0, 11.05, 0))}
    # 假铆钉：真铆钉两两之间的空位（落在炉门里的不算），每项是方位角；半径、高、间距各圈一样
    half = lambda n, a0: [round(a0 + 360 / n * (i + 0.5), 3) for i in range(n)]
    slots = {"drum_low": dict(r=3.62, y=1.3, az=[a for a in half(26, 90) if abs(a % 360 - DOOR) > 9]), "drum_high": dict(r=3.62, y=3.9, az=half(26, 90)), "eave": dict(r=9.80, y=4.645, az=half(40, 0))}
    wear = {n: (0.080, hammered(0.34, 0.010, 0.036, i, shell=True)) for i, n in enumerate(("dome_low_a", "dome_low_b", "dome_high", "drum_wall_a", "drum_wall_b"))}
    wear |= {n: (0.055, hammered(0.26, 0.005, 0.009, 9 + i)) for i, n in enumerate(("dome_strap", "eave", "cap_neck", "cap_lid", "col_out", "col_in", "col_core"))}
    return Asset("scald_dome", [], pl, prepare=worn(wear), layout=layout, sockets=sockets, rig_notes={"rivet_slots": slots}, cage=0.05, micro=0.07, lods=(0.45, 0.2, 0.08), lod_err=(0.008, 0.02, 0.04))
