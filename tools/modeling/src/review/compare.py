"""参考图和预览并排。用法：python src/review/compare.py 资产名
每件资产的机位和灯光写在它自己的 src/assets/<名>.py 里：def compare(k)，k 就是本模块。"""
import functools
import importlib
import json
import subprocess
import sys

from viewer import ROOT, Model, Viewer, cv2, np, save, xf

from pipeline.places import CONCEPT

PORTRAITS = CONCEPT.parents[1] / "images/final"          # 单只怪的立绘


def ref(name, box=None, w=1400):
    """name：images/final 里的文件名，或者 "concept/01.jpg"。box：裁哪一块，占宽高的比例（左, 上, 右, 下）。"""
    p = CONCEPT / name[8:] if name.startswith("concept/") else PORTRAITS / name
    im = cv2.cvtColor(cv2.imdecode(np.fromfile(p, np.uint8), 1), cv2.COLOR_BGR2RGB); H, W = im.shape[:2]
    if box:
        im = im[int(box[1] * H):int(box[3] * H), int(box[0] * W):int(box[2] * W)]
    return cv2.resize(im, (w, round(w * im.shape[0] / im.shape[1])), interpolation=cv2.INTER_AREA)


@functools.cache
def layout():
    """灰模 layout.js 里的 L（各件的位置尺寸）、CAMS（机位）、LIGHT（主光）。"""
    js = "import{readFileSync as r}from'fs';const m=await import('data:text/javascript;base64,'+r(process.argv[1]).toString('base64'));console.log(JSON.stringify({L:m.L,CAMS:m.CAMS,LIGHT:m.LIGHT}))"
    return json.loads(subprocess.run(["node", "--input-type=module", "-e", js, str(CONCEPT / "_blockout/layout.js")], capture_output=True, text=True, check=True).stdout)


def world(key):
    """灰模里一件东西的世界矩阵，原点在水面。"""
    d = layout()["L"][key]; return xf.T(d["x"], 0, d["z"]) @ xf.R("y", np.degrees(d.get("ry", 0.0)))


def cam(n):
    """灰模第 n 号机位，世界坐标：(眼睛, 看向, 竖直视场角)，直接喂给 Viewer.render。3 号本来是炉筒自己的坐标，这里已经换算好。"""
    c = layout()["CAMS"][str(n)]; M = world(c["local"]) if "local" in c else np.eye(4)
    return xf.apply(M, np.array(c["pos"], float)), xf.apply(M, np.array(c["look"], float)), c["fov"]


def side(a, b):
    h = min(a.shape[0], b.shape[0]); return np.concatenate([a[:h], np.full((h, 8, 3), 255, np.uint8), b[:h]], 1)


def model(name):
    return Model(ROOT / f"out/{name}/{name}.glb")


def bloom(im, px, r):
    """灯周围的光晕，引擎里由泛光做，这里只为了并排时好比。"""
    h, w = im.shape[:2]; y, x = np.mgrid[:h, :w]; d = np.hypot(x - px[0], y - px[1]) / r; g = 0.55 * np.exp(-d * 1.6) + 0.35 * np.exp(-d * d * 6)
    return (255 - (255 - im.astype(float)) * (1 - np.clip(g[..., None] * [1.0, 0.66, 0.27], 0, 1))).astype(np.uint8)


if __name__ == "__main__":
    n = sys.argv[1]
    importlib.import_module(f"assets.{n}").compare(sys.modules["__main__"])
