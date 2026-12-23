"""资产检查。用法：python src/check/check.py [资产名...]；每件一个进程，任何一项不过就返回非零。"""
import importlib
import json
import os
import subprocess
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from numba import njit  # noqa: E402

from pipeline import glb, surface  # noqa: E402
from pipeline.places import ENGINE, ROOT  # noqa: E402

MB = 1 << 20


class Report:
    def __init__(self, name):
        self.name, self.bad, self.lines = name, 0, []

    def __call__(self, ok, what, detail=""):
        self.bad += not ok; self.lines.append(f"  {'通过' if ok else '不过'}  {what}  {detail}")

    def ask(self, what, detail):
        """这里判不了、要别处量过才算的，不算通过也不算不过。"""
        self.lines.append(f"  待量  {what}  {detail}")


@njit(cache=True)
def coverage(tri, n):
    """每个像素中心被几个 UV 三角盖住。"""
    out = np.zeros((n, n), np.int32)
    for k in range(len(tri)):
        a, b, c = tri[k, 0] * n, tri[k, 1] * n, tri[k, 2] * n
        d = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        if abs(d) < 1e-9:
            continue
        for y in range(max(0, int(min(a[1], b[1], c[1]))), min(n, int(max(a[1], b[1], c[1])) + 1)):
            for x in range(max(0, int(min(a[0], b[0], c[0]))), min(n, int(max(a[0], b[0], c[0])) + 1)):
                px, py = x + 0.5, y + 0.5
                u = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / d; v = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / d
                if u > 1e-4 and v > 1e-4 and 1 - u - v > 1e-4:
                    out[y, x] += 1
    return out


def check_files(r, d, n):
    glbs = sorted(d.glob("*.glb")); size = {}; most = getattr(importlib.import_module(f"assets.{n}"), "BUDGET_MB", 20)
    for p in glbs:                                       # 只算网格和动作；内嵌的 PNG 进引擎时换成 KTX2，另算
        js, _ = glb.parse(p); size[p] = p.stat().st_size - sum(js["bufferViews"][i["bufferView"]]["byteLength"] for i in js.get("images", []))
    s = {p: cv2.imread(str(p), cv2.IMREAD_UNCHANGED).shape[:2] for p in d.glob("*.png")}; r(all(max(q) <= 2048 for q in s.values()), "贴图 ≤ 2048", str(set(s.values())))
    # 进引擎时贴图是 KTX2（BC7/BC5，每像素 1 字节，加 mip 三分之一）
    # 上限说的是导入引擎后的整包：Boss 48 MB（资产脚本里写 BUDGET_MB = 48），其他 20 MB。这里只能照没压的估，估得过就一定过，估不过要导入了量
    geo = sum(size.values()); tex = sum(h * w * 4 / 3 for h, w in s.values()); raw = (geo + tex) / MB; what = f"导入引擎后整包 ≤ {most} MB"
    if raw <= most:
        r(True, what, f"没压时估 {raw:.1f}")
    else:
        r.ask(what, f"没压时估 {raw:.1f}（网格 {geo / MB:.1f} + 贴图 {tex / MB:.1f}），压完会小不少，以 pnpm import-model 报的大小为准")
    if (ENGINE / "node_modules/@gltf-transform").exists():
        q = subprocess.run(["node", str(Path(__file__).with_name("engine_load.mjs")), str(ENGINE), *map(str, glbs)], capture_output=True, text=True, encoding="utf8")
        info = json.loads(q.stdout) if q.returncode == 0 else {}
        r(bool(info) and all(v["ok"] for v in info.values()), "引擎 parseGlb 能读", q.stderr[-300:] if not info else "；".join(f"{k} {v['tris']} 三角 {v['draws']} 批" for k, v in info.items()))
    else:
        r.lines.append("  跳过  引擎 parseGlb（引擎仓库没装依赖）")


def check_mesh(r, m, geo):
    nz = max(np.abs(np.linalg.norm(g[1], axis=1) - 1).max() for g in geo); tz = max(np.abs(np.linalg.norm(g[2][:, :3], axis=1) - 1).max() for g in geo)
    r(nz < 0.02 and tz < 0.02, "法线、切线单位长", f"{nz:.4f} {tz:.4f}"); r(all(set(np.unique(g[2][:, 3])) <= {-1.0, 1.0} for g in geo), "切线 w = ±1")
    lo = min(g[3].min() for g in geo); hi = max(g[3].max() for g in geo); r(lo >= 0 and hi <= 1, "UV 在 0–1 内", f"{lo:.3f}..{hi:.3f}")
    # 同一部件重复摆放会共用 UV，先去掉一模一样的三角再数重叠
    for a in sorted({g[5]["extras"]["maps"]["normal"] for g in geo}):
        t = np.concatenate([g[3][g[4]] for g in geo if g[5]["extras"]["maps"]["normal"] == a]); k = np.round(np.sort(t.reshape(len(t), 3, 2).view("f8,f8").reshape(len(t), 3), axis=1).view("f8").reshape(len(t), 6), 5)
        _, i = np.unique(k, axis=0, return_index=True); c = coverage(t[i], 1024); over = (c > 1).sum() / max(1, (c > 0).sum()); r(over < 0.002, f"UV 不重叠 {a[:-7]}", f"重叠 {over:.3%}，利用率 {(c > 0).mean():.0%}")

    # 交给材质库的两样：米制 UV 和顶点色
    big, tot, worst = 0.0, 0.0, []
    for g in geo:
        cfg = g[5]["name"].split("/")[-1].split("#")[0]
        if cfg in surface.UV_MODE:
            continue
        hi_, lo_, ar = surface.stretch(g[6][0], g[4], g[6][2]); bad = (ar * ((hi_ > 1.35) | (lo_ < 0.74))).sum(); big += bad; tot += ar.sum(); worst.append((bad / max(ar.sum(), 1e-9), cfg))
    r(big < 0.12 * max(tot, 1e-9), "米制 UV：拉伸超过三成的面积 < 12%", f"{big / max(tot, 1e-9):.1%}，最多的是 {max(worst, default=(0, '无'))[1]} {max(worst, default=(0, ''))[0]:.1%}")
    own = lambda g: g[5]["name"].split("/")[-1].split("#")[0] in surface.OWN_COLOR; baked, drawn = [g[6][3] for g in geo if not own(g)], [g[6][3] for g in geo if own(g)]
    if baked:
        c = np.concatenate(baked); white = (c > 0.98).all(1).mean(); r(white == 0 and np.ptp(c[:, 0]) > 0.2, "顶点色有内容、没有全白", f"曲率 {c[:, 0].min():.2f}..{c[:, 0].max():.2f}，遮蔽 {c[:, 1].min():.2f}..{c[:, 1].max():.2f}，邻近最大 {c[:, 3].max():.2f}")
    if drawn:       # 只读顶点色的材质：曲率按约定填常数，不查；另外三个通道要有内容
        c = np.concatenate(drawn); lo, hi = c.min(0), c.max(0); r(not (c > 0.98).all(1).any() and (hi - lo)[1:].min() > 0.2, "自带的顶点色有内容、没有全白", f"遮蔽 {lo[1]:.2f}..{hi[1]:.2f}，部位 {lo[2]:.2f}..{hi[2]:.2f}，邻近 {lo[3]:.2f}..{hi[3]:.2f}")


def angle(a, b):
    return np.degrees(np.arccos(np.clip((a * b).sum(-1) / np.linalg.norm(a, axis=-1) / np.linalg.norm(b, axis=-1), -1, 1)))


class Clip:
    """一段动作采样后的样子，给通用检查和各资产自己的 check_clip 用。"""

    def __init__(self, r, m, rig, clip):
        self.report, self.m, self.rig, self.clip = r, m, rig, clip; self.dur = m.duration(clip); self.ts = np.linspace(0, self.dur, 97)
        self.W = np.array([m.world(clip, t) for t in self.ts]); self.W0 = np.array(m.world()); self.ix = m.names.index; self.moved = {m.names[c[0]] for c in m.anims[clip]}
        b = self.ix("body" if "body" in m.names else rig["bones"][0]["name"]); self.root = np.linalg.inv(self.W[:, b])[:, :3, :3]; self.root0 = np.linalg.inv(self.W0[b])[:3, :3]       # 没有躯干的按根骨算

    def axis(self, bone, k=1):
        return self.W[:, self.ix(bone), :3, k]

    def in_body(self, bone, k=1, rest=False):
        """骨骼第 k 根轴在身体空间里的方向。"""
        return (self.root0 @ self.W0[self.ix(bone), :3, k])[None] if rest else np.einsum("tij,tj->ti", self.root, self.axis(bone, k))

    def within(self, what, ranges, slack=0.5):
        rows = {k: (float(np.min(v)), float(np.max(v)), lo, hi) for k, (v, lo, hi) in ranges.items()}
        self.report(all(a >= lo - slack and b <= hi + slack for a, b, lo, hi in rows.values()), f"{self.clip} 关节范围 {what}", " ".join(f"{k} {a:.0f}..{b:.0f}/{lo}..{hi}" for k, (a, b, lo, hi) in rows.items()))


def check_legs(c):
    """有 ik_legs 的怪都能用，几节腿都行：髋和各关节范围、支撑脚滑动、着地脚数、穿地。脚尖节点叫 <腿名>_foot。"""
    r, rig = c.report, c.rig; lim = rig["limits_deg"]; rows = {}
    for leg, bs in rig["ik_legs"].items():
        v, v0 = c.in_body(bs[0]), c.in_body(bs[0], rest=True)[0]; y = np.degrees(np.arctan2(v[:, 0], v[:, 2]) - np.arctan2(v0[0], v0[2])); seg = [b[len(leg) + 1:] for b in bs]; hip = lim.get(f"leg_{seg[0]}", {})
        got = {("髋左右", "yaw"): (y + 180) % 360 - 180, ("髋上下", "pitch"): np.degrees(np.arcsin(v[:, 1]) - np.arcsin(v0[1]))}
        for (what, k), a in got.items():
            if k in hip:
                rows.setdefault(what, ([], *hip[k]))[0].append(a)
        for up, lo, s in zip(bs, bs[1:], seg[1:]):
            if f"leg_{s}" in lim:
                rows.setdefault(s, ([], *lim[f"leg_{s}"]["x"]))[0].append(angle(c.axis(up), c.axis(lo)))
    c.within("腿", rows)
    v = rig["walk"]["speed_mps"] if "walk" in c.clip else 0.0; way = np.array([1, 0, 0] if rig["walk"]["axis"] == "+X" else [0, 0, 1]); slip = 0.0; low = 1e9; down = []
    for leg in rig["ik_legs"]:
        p = c.W[:, c.ix(f"{leg}_foot"), :3, 3] + np.outer(c.ts * v, way); on = p[:, 1] < 0.012; down.append(on); low = min(low, p[:, 1].min()); i = 0
        while i < len(on):                                      # 每段连续踩住的帧
            j = i
            while j + 1 < len(on) and on[i] and on[j + 1]:
                j += 1
            if on[i] and j - i > 4:
                q = p[i + 1:j, [0, 2]]; slip = max(slip, float(np.linalg.norm(q - q[len(q) // 2], axis=1).max()))
            i = j + 1
    r(slip <= 0.02, f"{c.clip} 支撑脚滑动 ≤ 2 厘米", f"{slip * 100:.2f} 厘米，速度 {v:.2f} 米/秒"); n = int(np.sum(down, axis=0).min()); r(n >= len(down) // 2, f"{c.clip} 至少一半脚着地", f"最少 {n} 只")
    dip = min(min(g[0][:, 1].min() for g in c.m.geometry(2, c.clip, t)) for t in np.linspace(0, c.dur, 13)); r(low > -0.01 and dip > -0.03, f"{c.clip} 不穿地", f"脚 {low:.3f}，全身 {dip:.3f}")


class Solid:
    """按骨骼分组的硬件表面，用来查互穿：每个面随它主要跟的那根骨骼走。"""

    def __init__(self, m, lod=2):
        m.geometry(lod); q = m.lods[lod]; js, b = q.js, q.bin; skin = [q.names[j] for j in js["skins"][0]["joints"]]; P, N, J = [], [], []
        for me in js["meshes"]:
            for p in me["primitives"]:
                F = glb.accessor(js, b, p["indices"]).reshape(-1, 3).astype(int); V = glb.accessor(js, b, p["attributes"]["POSITION"]).astype(float)[F]; w = glb.accessor(js, b, p["attributes"]["WEIGHTS_0"]).argmax(1)
                j = glb.accessor(js, b, p["attributes"]["JOINTS_0"])[np.arange(len(w)), w][F[:, 0]]; n = np.cross(V[:, 1] - V[:, 0], V[:, 2] - V[:, 0]); a = np.linalg.norm(n, axis=1); ok = a > 1e-10
                # 每个面撒点，平均 2 厘米一个
                k = np.repeat(np.flatnonzero(ok), np.maximum(1, np.ceil(a[ok] / 2 / 4e-4)).astype(int)); u = np.random.default_rng(1).dirichlet((1, 1, 1), len(k)); P.append((V[k] * u[:, :, None]).sum(1)); N.append(n[k] / a[k, None]); J.append(j[k])
        self.P, self.N, self.bone = np.concatenate(P), np.concatenate(N), np.array(skin)[np.concatenate(J)]

    def at(self, c, t, bones):
        out = [(self.P[k] @ X[:3, :3].T + X[:3, 3], self.N[k] @ X[:3, :3].T) for b in bones if (k := self.bone == b).any() for X in [c.W[t, c.ix(b)] @ np.linalg.inv(c.W0[c.ix(b)])]]
        return np.concatenate([o[0] for o in out]), np.concatenate([o[1] for o in out])


def check_touch(c, solid, pairs):
    """rig_notes 的 no_touch：[[甲组骨骼], [乙组骨骼], 允许陷进去几米]。甲的点落在乙最近那块表面的背后就算穿。"""
    from scipy.spatial import cKDTree
    for a, b, tol in pairs:
        worst, when = 0.0, 0.0
        for t in range(0, len(c.ts), 6):
            (p, _), (q, n) = solid.at(c, t, a), solid.at(c, t, b); d, i = cKDTree(q).query(p, k=4, distance_upper_bound=0.25); ok = np.isfinite(d[:, 3])
            if ok.any():                                     # 最近四个点都说在背后才算，免得棱边误报
                s = -((p[ok][:, None] - q[i[ok]]) * n[i[ok]]).sum(2); k = float(s.min(1).max())
                worst, when = max((worst, when), (k, c.ts[t]))
        c.report(worst <= tol, f"{c.clip} 不互穿 {a[0]} 等对 {b[0]} 等", f"最深 {worst * 100:.1f} 厘米（{when:.2f} 秒），允许 {tol * 100:.1f}")


def check_rig(r, m, rig, d, mod):
    js = m.js; r(len(js["skins"][0]["joints"]) <= 255, "骨骼数", str(len(js["skins"][0]["joints"]))); bad = []
    for f in sorted(d.glob("*.glb")):
        j, b = glb.parse(f); w = [glb.accessor(j, b, p["attributes"]["WEIGHTS_0"]).sum(1) for q in j["meshes"] for p in q["primitives"]]
        bad += [f.name] * (not all((np.abs(x - 1) < 1e-6).all() for x in w))
    r(not bad, "各级权重和 = 1", " ".join(bad)); r(all(s["interpolation"] == "LINEAR" for a in js.get("animations", []) for s in a["samplers"]), "动画都是线性采样")
    solid = Solid(m) if rig.get("no_touch") else None
    for clip in m.anims:
        err = max(float(np.abs(v[0] - v[-1]).max()) for _, _, _, v in m.anims[clip]); c = Clip(r, m, rig, clip); c.angle = angle
        r(err < 2e-3 or clip not in rig.get("loops", m.anims), f"{clip} 首尾相接", f"{c.dur:.2f} 秒，差 {err:.5f}")
        if rig.get("ik_legs") and any(b[0] in c.moved for b in rig["ik_legs"].values()):
            check_legs(c)
        if solid:
            check_touch(c, solid, rig["no_touch"])
        if hasattr(mod, "check_clip"):
            mod.check_clip(c)


def main(n):
    from review.viewer import Model
    d = ROOT / "out" / n; r = Report(n); m = Model(d / f"{n}.glb"); rig = json.loads((d / f"{n}.rig.json").read_text(encoding="utf8")); st = json.loads((d / f"{n}.stats.json").read_text(encoding="utf8")); geo = m.geometry(0); mod = importlib.import_module(f"assets.{n}")
    check_files(r, d, n); check_mesh(r, m, geo); [r(abs(x - w) <= tol, f"尺寸 {k}", f"{x:.3f}，设计 {w}") for k, (x, w, tol) in mod.measure(geo).items()]; r(st.get("bake_miss", 0) < 0.03, "烘焙没打中 < 3%", f"{st.get('bake_miss', 0):.2%}")
    r(all(a > b for a, b in zip(st["tris"], st["tris"][1:])), "分级面数递减", str(st["tris"]))
    if rig.get("bones"):
        check_rig(r, m, rig, d, mod)
    print("\n".join([f"{n}：{'全部通过' if not r.bad else f'{r.bad} 项不过'}", *r.lines])); return r.bad


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf8"); names = sys.argv[1:] or sorted(p.name for p in (ROOT / "out").iterdir() if p.is_dir())
    if len(names) == 1:
        sys.exit(main(names[0]) > 0)
    ps = [subprocess.Popen([sys.executable, __file__, n], stdout=subprocess.PIPE, text=True, encoding="utf8", env={**os.environ, "PYTHONUTF8": "1"}) for n in names]
    for p in ps:
        print(p.communicate()[0])
    sys.exit(sum(p.returncode for p in ps) > 0)
