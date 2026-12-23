"""挂肉的秤：扁圆表盘，下面一只大铁钩。原点在挂环顶，表盘朝 +Z。挂在裂隙闸门（rift_gate）的 socket_scale 上，结账时把触腕挂到 socket_meat。"""
import numpy as np

from pipeline.anim import smooth
from pipeline.assemble import Asset, Bone, Place
from pipeline.xf import R, T

from ._heavy import FRONT
from ._wear import cast, worn

NEEDLE, HOOK = (0, -0.24, 0.055), (0, -0.43, 0)
VIEW = dict(at=(0, -0.42, 0), dist=2.6, h=0.1, fov=26, r=0.8, ground=False)


def show(t):
    """演示：挂上重物，指针甩过头再停住，钩子往下一沉、晃几下；拿下来。4 秒，首尾相接。"""
    e = lambda a, b: float(smooth((t - a) / (b - a))); k = e(0.4, 0.8) - e(3.0, 3.4); ring = np.exp(-2.2 * max(t - 0.6, 0)) * np.sin(11 * max(t - 0.6, 0)) * (t < 3.0) * (1 - e(2.5, 3.0))
    return {"scale_needle": R("z", -230 * k - 40 * ring), "scale_hook": T(0, -0.05 * k - 0.012 * ring, 0) @ R("z", 5 * ring)}


def make():
    bones = [Bone("root", None, np.eye(4)), Bone("scale_needle", "root", T(*NEEDLE)), Bone("scale_hook", "root", T(*HOOK))]; pl = []
    put = lambda n, bone, **k: pl.append(Place(n, FRONT, bone, group=bone, **k))
    put("scale_ring", "root"); put("scale_drum", "root"); put("scale_bezel", "root", touch=0.4); put("scale_face", "root", tex=1.4); put("scale_mark", "root", tex=1.2, lod_max=1)
    put("scale_needle", "scale_needle", tex=1.2); put("hook_eye", "scale_hook"); put("hook_body", "scale_hook", touch=0.7)
    wear = {n: (0.005, cast(0.05, 0.0007, 0.0016, i)) for i, n in enumerate(("scale_drum", "hook_body"))}
    rest = {b.name: b.M for b in bones}
    notes = {"forward": "+Z", "up": "+Y", "units": "m", "scale_needle": "绕 Z 转，0 空秤，-360 度满量程", "scale_hook": "沿 Y 往下沉 0 到 0.08 米，绕 Z、X 晃", "place": "挂在 rift_gate 的 socket_scale，或任何有梁的地方"}
    return Asset("meat_scale", bones, pl, prepare=worn(wear), clips={"scale_show": (4.0, 30, lambda t: {n: rest[n] @ X for n, X in show(t).items()})}, sockets={"meat": ("scale_hook", T(0.025, -0.725, 0))}, rig_notes=notes, res=512, cage=0.008, micro=0.012, lods=(0.5, 0.25, 0.12), lod_err=(0.002, 0.005, 0.012))


def measure(geo):
    P = np.concatenate([g[0] for g in geo])
    return {"总长": (np.ptp(P[:, 1]), 0.90, 0.05), "表盘宽": (np.ptp(P[P[:, 1] > -0.4][:, 0]), 0.356, 0.01)}
