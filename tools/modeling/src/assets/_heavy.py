"""三只重型怪（老汽包、添煤的、借檐的）共用：读骨架文件、摆姿势、和设定图同机位并排。下划线开头，build.py 不把它当资产。"""
import json
import re
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from assets import _soft
from pipeline.assemble import Bone
from pipeline.places import CONCEPT
from pipeline.xf import R, S, T, bone_frame

ROOT = Path(__file__).resolve().parents[2]
FRONT = R("x", 90)                  # 这样摆的部件，脚本里写的 (x, y, z) 就是模型坐标：X 左、Y 上、Z 前
LEFT = re.compile(r"_l(?=\d|_|$)")      # leg_l1、arm_l_hand 是左边；gum_low 不是
SIDES = {"l": 1, "r": -1}
unit = lambda v: np.asarray(v, float) / np.linalg.norm(v)


class Skeleton:
    """src/sculta/<名>/skeleton.json：和引擎方块骨架同一种格式，名字带 _l 的自动镜像出 _r。
    有 to 的骨头 +Y 指向末端、+Z 朝背侧；没有的和模型轴平行。"""

    def __init__(self, asset, dorsal=None):
        raw = json.loads((ROOT / f"src/sculta/{asset}/skeleton.json").read_text(encoding="utf8"))["bones"]
        flip = lambda n: LEFT.sub("_r", n, count=1); self.at, self.to, self.parent = {}, {}, {}
        for n, b in raw.items():
            for m, k in ((n, 1.0), (flip(n), -1.0)) if LEFT.search(n) else ((n, 1.0),):
                if m != n and m in raw:                         # 右边单独写了的以它为准
                    continue
                p = b.get("parent"); self.parent[m] = flip(p) if p and m != n else p; self.at[m] = np.array(b["at"], float) * [k, 1, 1]
                if "to" in b:
                    self.to[m] = np.array(b["to"], float) * [k, 1, 1]
        self.M = {n: self._frame(n, (dorsal or {})) for n in self.at}

    def _frame(self, n, dorsal):
        if n not in self.to:
            return T(*self.at[n])
        d = next((v for k, v in dorsal.items() if n.startswith(k)), (0, 0, 1))
        return bone_frame(self.at[n], self.to[n], d)

    def bones(self):
        return [Bone(n, self.parent[n], self.M[n]) for n in self.at]

    def pose(self, dofs):
        """dofs: 骨骼 -> 绕模型轴的变换（转动以关节为心）。返回 骨骼 -> 乘在局部矩阵右边的变换，给审查图摆姿势用。"""
        out = {}
        for n, X in dofs.items():
            A = self.M[n][:3, :3]; m = np.eye(4); m[:3, :3] = A.T @ X[:3, :3] @ A; m[:3, 3] = A.T @ X[:3, 3]; out[n] = m
        return out


    def aim(self, chain):
        """chain: [(骨骼, 指向, 背侧)]，从根到尖都写目标朝向（模型空间）。返回给 pose 用的逐节转动。"""
        out, acc = {}, np.eye(3)
        for n, d, up in chain:
            D = bone_frame((0, 0, 0), unit(d), up)[:3, :3] @ self.M[n][:3, :3].T; m = np.eye(4); m[:3, :3] = acc.T @ D; out[n] = m; acc = D
        return out


def side(s):
    """左侧写好的部件摆到另一侧。"""
    return S(SIDES[s], 1, 1)


def ref_crop(k, n, box):
    """设定图裁一块。box 是 2720 x 1530 上的像素。"""
    im = k.cv2.cvtColor(k.cv2.imdecode(np.fromfile(CONCEPT / f"{n:02d}.jpg", np.uint8), 1), k.cv2.COLOR_BGR2RGB)
    return im[box[1]:box[3], box[0]:box[2]]


def beside(k, ref, im):
    h = im.shape[0]; ref = k.cv2.resize(ref, (round(ref.shape[1] * h / ref.shape[0]), h), interpolation=k.cv2.INTER_AREA)
    return np.concatenate([ref, np.full((h, 8, 3), 255, np.uint8), im], 1)


def bundles(u, v, n, seed, f, warp=0.35, taper=0.10):
    """并排的肌肉束。u：横着绕一圈 0..1，v：顺着束走的坐标（米或弧度），n：几束，f：束沿 v 一鼓一收的频率（绕圈走的要给整数）。
    返回每个点的束高 0..1（沟底是 0）和横向坐标（雕细纤维用）。束有粗有细，各自在不同的地方收细。"""
    r = np.random.default_rng(seed); ph = r.uniform(0, 2 * np.pi, n + 2); q = r.uniform(0.72, 1.0, n + 2); f2 = max(1, round(f * 0.4)) if float(f).is_integer() else f * 0.4
    U = u * n + warp * (np.sin(2 * np.pi * 3 * u + ph[0]) + 0.6 * np.sin(2 * np.pi * 7 * u + ph[1])) * min(1.0, n / 24) + 0.22 * np.sin(f2 * v + ph[2] + 4 * np.pi * u); k = np.floor(U).astype(int); x = U - k - 0.5; k = k % n
    w = 0.52 - taper + taper * np.sin(f * v + ph[k]); return q[k] * np.sqrt(np.clip(1 - (x / w) ** 2, 0, 1)) ** 0.8 * (1 - 2 * taper + 2 * taper * np.sin(f * v + ph[k])), U


def emboss(part, fn, k=0.9):
    """把高模的雕刻也压进低模：肉束这种大起伏，只靠法线从侧面看是平的。展开不动。"""
    out = []
    for m, V, F, uv in part["lo"][2]:
        Q, G, _ = _soft.weld(V, F); N = _soft.vertex_normals(Q, G); i = cKDTree(Q).query(V)[1]; d = np.asarray(fn(Q, N)[0]); d = N * d[:, None] if d.ndim == 1 else d; out.append((m, V + k * d[i], F, uv))
    part["lo"][2][:] = out


def same_view(k, asset, name, n, crop, eye, at, height, pose=None, part=(0, 0, 1, 1), scale=1.3, sun=(-0.35, 0.75, 0.9), hips=None):
    """和设定图同一个机位并排，存 review/<资产>_vs_<名>.jpg。正交机位用很远的窄视场代替：eye、at 是模型坐标，height 是画面高多少米；part 只看画面里的一块（0..1）。"""
    ref = ref_crop(k, n, crop); w, h = round(ref.shape[1] * scale), round(ref.shape[0] * scale); at = np.array(at, float); d = unit(np.array(eye, float) - at); far = 60.0
    m = k.model(asset); sk = Skeleton(asset, hips or {}); v = k.Viewer(w, h)
    v.set(sun=sun, sun_col=(2.6, 2.55, 2.45), env=1.25, wet=0.12, exposure=1.35, bg=((0.27, 0.27, 0.25), (0.27, 0.27, 0.25)))
    im = v.render([(m, m.geometry(0, override=pose(sk) if pose else None), np.eye(4))], at + d * far, at, fov=2 * np.degrees(np.arctan(height / 2 / far)), shadow_r=height * 1.1)
    ref = k.cv2.resize(ref, (w, h), interpolation=k.cv2.INTER_CUBIC); s = np.s_[round(part[1] * h):round(part[3] * h), round(part[0] * w):round(part[2] * w)]
    k.save(k.ROOT / f"review/{asset}_vs_{name}.jpg", beside(k, ref[s], im[s]))
