"""沸雨檐城的世界摆放和对图：尺寸、机位直接读灰模 layout.js，不另抄一份。下划线开头，build.py 不把它当资产。

用法（在各资产的 compare(k) 里）：
    shot(k, "scald_dome", {"eave": (20, 540, 700, 760)})
框是效果图 2720 x 1530 上的像素。输出 review/<名>_vs_ref.jpg：每行一个框，左边效果图、中间模型、右边把模型轮廓描在效果图上。
"""
import functools
import json
import subprocess
from pathlib import Path

import cv2
import numpy as np

from pipeline.places import CONCEPT
from pipeline.xf import R, T

ROOT = Path(__file__).resolve().parents[2]
FULL = (2720, 1530)
LAMP_TOP = 0.38                                                # 油灯原点照灰模 P.lamp（灯罩里）；挂点（直铁杆下端）在它上面这么多


@functools.cache
def layout():
    """灰模的 L 和 CAMS。layout.js 是没有依赖的 ES 模块，交给 node 求值再取回来。"""
    js = "import{readFileSync as r}from'fs';const m=await import('data:text/javascript;base64,'+r(process.argv[1]).toString('base64'));console.log(JSON.stringify({L:m.L,CAMS:m.CAMS,LIGHT:m.LIGHT}))"
    return json.loads(subprocess.run(["node", "--input-type=module", "-e", js, str(CONCEPT / "_blockout/layout.js")], capture_output=True, text=True, check=True).stdout)


def world(key):
    """灰模里一件东西的世界矩阵；原点都在水面。"""
    d = layout()["L"][key]
    return T(d["x"], 0, d["z"]) @ R("y", np.degrees(d.get("ry", 0.0)))


def project(P, cam=1):
    """世界坐标 -> 效果图像素，和离镜头的深度。"""
    c = layout()["CAMS"][str(cam)]; e, at = np.array(c["pos"], float), np.array(c["look"], float)
    f = at - e; f /= np.linalg.norm(f); s = np.cross(f, (0, 1, 0)); s /= np.linalg.norm(s); u = np.cross(s, f); k = FULL[1] / 2 / np.tan(np.radians(c["fov"]) / 2)
    d = np.atleast_2d(P) - e; z = d @ f
    return np.stack([FULL[0] / 2 + k * (d @ s) / z, FULL[1] / 2 - k * (d @ u) / z], 1), z


def stage():
    """本组资产在世界里的位置：资产名 -> [世界矩阵]。搭场景可以直接用这张表。"""
    from . import cauldron_lid, lamp_post, scald_dome, tin_shed
    L = layout()["L"]; dome, lid, shed = world("dome"), world("lid"), world("shed"); posts = [T(x, 0, z) @ R("y", np.degrees(a)) for x, z, a in L["lampPosts"]]
    out = {"scald_dome": [dome], "round_deck": [dome], "boardwalk": [np.eye(4)], "lamp_post": posts, "steam_valve": [T(L["valve"]["x"], 0, L["valve"]["z"]) @ R("y", np.degrees(-0.25))], "cauldron_lid": [lid], "tin_shed": [shed],
           "oil_lamp": [dome @ M for M in scald_dome.lamps()] + [lid @ cauldron_lid.LAMP], "oil_lamp_red": [M @ lamp_post.LAMP for M in posts]}
    for a, Ms in tin_shed.fittings().items():
        out[a] = out.get(a, []) + [shed @ M for M in Ms]
    return out


def reference(n=1):
    return cv2.cvtColor(cv2.imdecode(np.fromfile(CONCEPT / f"{n:02d}.jpg", np.uint8), 1), cv2.COLOR_BGR2RGB)


def outline(im, mask_im, color=(0, 255, 120)):
    e = cv2.Canny(cv2.GaussianBlur(cv2.cvtColor(mask_im, cv2.COLOR_RGB2GRAY), (0, 0), 1.2), 18, 45); out = im.copy(); out[e > 0] = color
    return out


def shot(k, name, boxes, n=1, mode=0, width=860, **light):
    """把 stage() 里已经生成的资产都摆进 n 号机位，和 n 号效果图比。mode=5 是素模，对形用；1 是素模加法线，看磨损；0 带贴图。"""
    items = [(a, X) for a, Xs in stage().items() for X in Xs if (ROOT / f"out/{a}/{a}.glb").exists()]
    CAMS = layout()["CAMS"]; c = CAMS.get(str(n), CAMS["1"])       # 02 和 01 同一个机位，只是下雨
    v = k.Viewer(*FULL, ss=1); L = layout()["LIGHT"]["from"]
    v.set(**(dict(sun=L, sun_col=(1.9, 1.95, 1.85), env=0.9, wet=0.5, bg=((0.42, 0.45, 0.42), (0.52, 0.56, 0.52))) | light))
    ms = {a: k.model(a) for a in dict.fromkeys(a for a, _ in items)}; geo = {a: m.geometry(0) for a, m in ms.items()}
    im = v.render([(ms[a], geo[a], X) for a, X in items], np.array(c["pos"], float), np.array(c["look"], float), fov=c["fov"], mode=mode, ground=False, shadow_r=20, shadow_at=(-2, 3, -10))
    ref = reference(n); over = outline(ref, im); rows = []
    for b in boxes.values():
        cut = [cv2.resize(q[b[1]:b[3], b[0]:b[2]], (width, round(width * (b[3] - b[1]) / (b[2] - b[0]))), interpolation=cv2.INTER_AREA) for q in (ref, im, over)]
        rows.append(np.concatenate(cut, 1))
    k.save(ROOT / f"review/{name}_vs_ref.jpg", np.concatenate(rows, 0))
    return im


def full_sheet(k, n=1):
    """整幅和 n 号效果图比，另加近处栈道、圆台两处放大。出 review/scald_set_0n_vs_ref.jpg。"""
    return shot(k, f"scald_set_{n:02d}", {"全幅": (0, 0, *FULL), "近处栈道": (1500, 940, 2720, 1530), "圆台": (900, 500, 2000, 1100)}, n=n, width=1360)


# 效果图 06 是拆件图：资产名 -> (框, 方位角, 俯角, 看向的高度, 离多远, 同框的别的资产)
SHEET = {
    "scald_dome": ((110, 270, 830, 780), 24, 7, 5.3, 38, ["round_deck"]), "tin_shed": ((1010, 360, 1570, 780), 28, 16, 2.1, 19, ["oil_lamp_red", "meat_hook", "barrel"]), "cauldron_lid": ((2200, 350, 2710, 690), -62, 8, 2.4, 23, ["oil_lamp"]),
    "steam_valve": ((840, 940, 1210, 1400), 18, 14, 1.0, 9.4, []), "lamp_post": ((1370, 820, 1570, 1300), 12, 4, 1.7, 12.6, ["oil_lamp_red"]), "oil_lamp_red": ((1730, 810, 2060, 1220), 0, 8, 0.15, 2.5, []),
    "meat_hook": ((2110, 840, 2300, 1290), 0, 4, -0.52, 2.7, []), "barrel": ((2440, 1020, 2660, 1300), 0, 16, 0.5, 2.8, []),
}


def beside_sheet(k, height=620):
    """和 06 拆件图逐件并排，出 review/scald_set_vs_06.jpg：每组左边效果图、右边模型。"""
    from . import cauldron_lid, lamp_post, tin_shed
    put = tin_shed.fittings(); ref = reference(6); cells = []
    extra = {"scald_dome": lambda a: [np.eye(4)], "tin_shed": put.get, "cauldron_lid": lambda a: [cauldron_lid.LAMP], "lamp_post": lambda a: [lamp_post.LAMP]}
    for n, (b, az, el, y, dist, more) in SHEET.items():
        w = round(height * (b[2] - b[0]) / (b[3] - b[1])); v = k.Viewer(w, height); v.set(sun=(-0.35, 0.8, 0.5), sun_col=(2.4, 2.3, 2.1), env=1.0, bg=((0.27, 0.27, 0.25), (0.29, 0.29, 0.27)))
        at = np.array([0, y, 0.0]) + ([1.1, 0, 0] if n == "steam_valve" else [0.35, 0, 0] if n == "lamp_post" else [0, 0, 0]); a, e = np.radians(az), np.radians(el)
        items = [(n, np.eye(4))] + [(m, M) for m in more for M in extra[n](m)]; ms = {m: k.model(m) for m, _ in items}
        im = v.render([(ms[m], ms[m].geometry(0), M) for m, M in items], at + dist * np.array([np.sin(a) * np.cos(e), np.sin(e), np.cos(a) * np.cos(e)]), at, fov=26, ground=False, shadow_r=dist * 0.3, shadow_at=at)
        cells.append(np.concatenate([cv2.resize(ref[b[1]:b[3], b[0]:b[2]], (w, height), interpolation=cv2.INTER_AREA), im, np.full((height, 14, 3), 12, np.uint8)], 1))
    rows, row = [], []
    for c in cells:
        if row and sum(q.shape[1] for q in row) + c.shape[1] > 2700:
            rows.append(row); row = []
        row.append(c)
    rows.append(row); W = max(sum(q.shape[1] for q in r) for r in rows)
    k.save(ROOT / "review/scald_set_vs_06.jpg", np.concatenate([np.pad(np.concatenate(r, 1), ((0, 14), (0, W - sum(q.shape[1] for q in r)), (0, 0)), constant_values=12) for r in rows]))
