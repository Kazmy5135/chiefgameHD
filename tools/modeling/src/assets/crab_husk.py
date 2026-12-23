"""空蟹壳：一只死了很久的大沸蟹，倒扣在水下格栅上，前后两个口，人能穿过去。直径 4、高 2.4，内壁刻着正字。
原点和灰模 prefab 一样在壳心的水面；转角已经带在里面，摆的时候只给位置 (3.5, 0, -47.5)。"""
import numpy as np

from pipeline.assemble import Asset, Place
from pipeline.xf import R, T

TURN = 25.5                                                     # 两个口对着来路和去路，照灰模 prefab
SPOT = T(3.5, 0, -47.5)
VIEW = dict(at=(0, 1.0, 0), dist=9, h=2.2, fov=36, r=3, ground=False)


inner = lambda c, n: n[:, 0] * c[:, 0] + n[:, 2] * c[:, 2] < 0.2 * np.hypot(c[:, 0], c[:, 2])      # 刻字那两片只要朝里的面


def make():
    pose = R("y", TURN) @ R("x", 2.5) @ R("z", -2.0)                # 塌得有点歪
    pl = [Place("husk_shell", bone="husk", near_y=0.0, tex=1.0), *(Place(f"husk_slate_{q}", bone="husk", tex=3.2, keep=inner) for q in "ab"), Place("husk_crown", bone="husk"), Place("husk_rim", bone="husk", uv="ring", tex=1.2), Place("husk_strap", bone="husk", tex=1.2),
          Place("husk_nozzle", bone="husk", tex=1.2, lod_max=2), Place("rivet_crown", bone="husk", tex=1.3, lod_max=2), Place("rivet_seam", bone="husk", tex=1.3, lod_max=2)]
    return Asset("crab_husk", [], pl, layout={"husk": [pose]}, cage=0.05, micro=0.03, lods=(0.5, 0.25, 0.12), lod_err=(0.004, 0.012, 0.03))


def measure(geo):
    P = np.concatenate([q[0] for q in geo]); a = np.radians(TURN); x = P[:, 0] * np.cos(a) - P[:, 2] * np.sin(a); z = P[:, 0] * np.sin(a) + P[:, 2] * np.cos(a)
    mid = P[np.hypot(P[:, 0], P[:, 2]) < 0.5][:, 1]; way = np.abs(x) < 0.45; low = P[way & (np.abs(z) > 0.9)][:, 1].min()
    side = np.abs(x[(np.abs(z) < 1.7) & (P[:, 1] < 1.2) & (P[:, 1] > 0)])
    return {"直径": (np.ptp(P[P[:, 1] < 0.5][:, 0]), 4.3, 0.15), "高": (P[:, 1].max(), 2.42, 0.08), "壳里净高（从水下路算）": (mid.min() + 0.12, 2.3, 0.2), "口的净高": (low + 0.12, 2.0, 0.1), "口的半宽": (side.min(), 1.0, 0.12)}
