"""裂隙闸门：老莫冰库后面那扇生铁冷库门，立在闸门棚 S1 的后侧。原点在门槛正中、台面高度；+Z 是正面，朝棚里。
门扇、手轮各一根骨头；挂肉的秤是单独一件 meat_scale，挂在 socket_scale。摆放：世界 (5.6, 0.5, 24.4)，绕 Y 转 180 度。"""
import numpy as np

from pipeline.anim import smooth
from pipeline.assemble import Asset, Bone, Place
from pipeline.xf import R, T, apply

from ._heavy import FRONT
from ._soft import fbm, sstep
from ._wear import cast, worn

HINGE, WHEEL = (1.30, 0, 0.37), (-0.30, 1.15, 0.66)
OPEN, TURN = 105, 540                                    # 门开多少度、开门前手轮转多少度
BUDGET_MB = 20                                           # 没压时的估算；导入后要 5 MB 以内
VIEW = dict(at=(-0.2, 1.45, 0), dist=9.5, h=1.0, fov=26, r=3.2)

FRAME = {"frame_body": {}, "frame_flange": {}, "frame_rib": {}, "frame_rivet": dict(tex=1.4, lod_max=1), "frame_foot": {}, "foot_bolt": dict(tex=1.3, lod_max=0), "frame_seat": {}, "frame_keep": dict(lod_max=2), "cold_pipe": {}, "pipe_clip": dict(lod_max=1),
         "side_plate": dict(tex=0.8), "side_band": dict(lod_max=2), "side_rivet": dict(tex=1.3, lod_max=0), "scale_arm": {}, "scale_brace": {}, "arm_bolt": dict(tex=1.3, lod_max=0), "scale_ring": dict(lod_max=2)}
DOOR = {"door_leaf": {}, "door_rim": {}, "door_rivet": dict(tex=1.4, lod_max=1), "door_strap": {}, "strap_bolt": dict(tex=1.3, lod_max=1), "door_boss": dict(tex=1.2), "boss_bolt": dict(tex=1.3, lod_max=0), "door_rod": dict(tex=1.2, touch=0.6), "door_guide": dict(lod_max=2),
        "door_gauge": dict(tex=1.4), "gauge_face": dict(tex=1.6), "gauge_mark": dict(tex=1.3, lod_max=0), "door_plug": dict(tex=0.6), "plug_rib": dict(tex=0.8, lod_max=2), "plug_bar": dict(tex=1.2, touch=0.7), "door_seal": dict(tex=0.5)}
FROST = ("frost_out_l", "frost_out_r", "frost_out_t", "frost_in_l", "frost_in_r", "frost_in_t", "frost_side_l", "frost_side_r", "frost_pipe_a", "frost_pipe_b", "frost_ice")
# 霜埂贴着铁的那一面看不见，不要：部件 -> 朝外的方向
OUT = {"frost_out": (0, 0, 1), "frost_side": (0, 0, 1), "frost_sill": (0, 0, 1), "frost_plug": (0, 0, -1), "frost_in_l": (1, 0, 0), "frost_in_r": (-1, 0, 0), "frost_in_t": (0, -1, 0)}
FROST_DOOR = ("frost_sill", "frost_plug_l", "frost_plug_r", "frost_plug_t")


def ice(name):
    """半透霜冰的遮罩 A：这里多厚，0 是薄薄一层透得见铁，1 是发白的厚霜。"""
    base = {"frost_out": 0.192, "frost_side": -0.158, "frost_sill": 0.489, "frost_plug": -0.093, "frost_in_l": -1.2, "frost_in_r": -1.2, "frost_in_t": -2.448}; d, b = next(((np.array(OUT[k], float), v) for k, v in base.items() if name.startswith(k)), (None, 0))

    def fn(P, C):
        P = apply(FRONT, P); n = fbm(P * 22, 3, 7)
        k = sstep(0.0, 0.011, P @ d - b) if d is not None else 0.42 if "pipe" in name else sstep(2.70, 2.86, P[:, 1]) * 0.6
        return np.concatenate([C[:, :3], np.clip(k * (0.85 + 0.7 * n) * (0.6 if "plug" in name else 1), 0, 1)[:, None]], 1)
    return fn


def grain(seed, amp=0.0022):
    """霜面：细碎的疙瘩。"""
    def fn(P, N):
        return amp * fbm(P * 40, 3, seed) + 0.5 * amp * np.abs(fbm(P * 95, 2, seed + 3))
    fn.slack = None
    return fn


def outer(name):
    d = next((np.array(v, float) for k, v in OUT.items() if name.startswith(k)), None)
    return None if d is None else lambda c, n: n @ d > -0.05


def show(t):
    """演示：转手轮、开门、停一下、关门、手轮转回去。8 秒，首尾相接。"""
    e = lambda a, b: float(smooth((t - a) / (b - a))); door = e(1.7, 3.7) - e(5.0, 6.6); wheel = e(0.2, 1.8) - e(6.5, 7.8)
    return {"gate_door": R("y", OPEN * door), "gate_wheel": R("z", TURN * wheel)}


def make():
    B = lambda n, p, q: Bone(n, p, T(*q)); bones = [Bone("root", None, np.eye(4)), B("gate_door", "root", HINGE), B("gate_wheel", "gate_door", WHEEL)]; pl = []
    put = lambda n, bone, group, **k: pl.append(Place(n, FRONT, bone, group=group, **k))
    for n, k in FRAME.items():
        put(n, "root", "arm" if n.startswith(("scale", "arm")) else "side" if n.startswith("side") else "frame", **k)
    for n in ("room_shell", "room_back", "room_band"):
        put(n, "root", "room", tex=0.15)
    for n in FROST:
        put(n, "root", "frame", tex=0.8, lod_max=1 if n == "frost_ice" else 9, keep=outer(n), mask=ice(n))
    for n in FROST_DOOR:
        put(n, "gate_door", "door", tex=0.8, keep=outer(n), mask=ice(n))
    for n, k in DOOR.items():
        put(n, "gate_door", "door", **k)
    for n in ("wheel_rim", "wheel_spoke", "wheel_hub"):
        put(n, "gate_wheel", "wheel", tex=1.4, touch=1.0)
    wear = {n: (0.016, cast(0.20, 0.0022, 0.006, i)) for i, n in enumerate(("frame_body", "door_leaf"))} | {n: (0.012, cast(0.12, 0.0016, 0.0045, 5 + i)) for i, n in enumerate(("frame_flange", "frame_rib", "frame_foot", "door_rim", "door_strap", "door_boss"))}
    wear |= {n: (0.010, cast(0.08, 0.0010, 0.0025, 15 + i)) for i, n in enumerate(("wheel_rim", "wheel_hub", "scale_arm"))} | {n: (0.008, grain(30 + i)) for i, n in enumerate(FROST[:-1] + FROST_DOOR)}
    rest = {b.name: b for b in bones}; local = {n: (np.linalg.inv(rest[b.parent].M) @ b.M if b.parent else b.M) for n, b in rest.items()}
    sockets = {"scale": ("root", T(-2.10, 2.772, 0.10)), "spawn": ("root", T(0, 0, -0.75)), "cold_light": ("root", T(0, 2.2, -0.55)), "frost_l": ("root", T(-1.45, 1.40, 0.20)), "frost_r": ("root", T(1.45, 1.40, 0.20)), "frost_top": ("root", T(0, 2.70, 0.20))}
    notes = {"forward": "+Z", "up": "+Y", "units": "m", "place": "世界 (5.6, 0.5, 24.4)，绕 Y 转 180 度", "gate_door": "绕 +Y 转，0 关，+105 全开，往棚里开", "gate_wheel": "绕 Z 转，开门前 +540 度"}
    return Asset("rift_gate", bones, pl, prepare=worn(wear), clips={"gate_show": (8.0, 30, lambda t: {n: local[n] @ X for n, X in show(t).items()})}, sockets=sockets, rig_notes=notes, cage=0.02, micro=0.02, lods=(0.45, 0.2, 0.09), lod_err=(0.004, 0.012, 0.035))


def measure(geo):
    P = np.concatenate([g[0] for g in geo]); F = P[np.abs(P[:, 2]) < 0.2]
    return {"门框顶高": (F[:, 1].max(), 2.955, 0.02), "两边铁板总宽": (np.ptp(P[:, 0]), 5.34, 0.03), "箱子最深": (P[:, 2].min(), -1.455, 0.02)}
