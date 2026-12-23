"""每件资产的审查图：转台、线框、贴图、米制 UV、动作连拍和视频。用法：python src/review/sheet.py [资产名 [turn wire maps uv clips]]，不带参数就全出"""
import importlib
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from viewer import ROOT, Model, Viewer, cv2, np, save, xf



def grid(ims, cols):
    rows = [np.concatenate(ims[i:i + cols], 1) for i in range(0, len(ims), cols)]
    return np.concatenate(rows, 0)


def label(im, s):
    im = im.copy(); cv2.putText(im, s, (14, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (20, 20, 20), 4, cv2.LINE_AA); cv2.putText(im, s, (14, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (255, 255, 255), 2, cv2.LINE_AA)
    return im


def cam(c, az):
    a = np.radians(az); return (c["at"][0] + c["dist"] * np.sin(a), c["at"][1] + c["h"] * 0.6, c["at"][2] + c["dist"] * np.cos(a))


def turn(m, n, c):
    v = Viewer(800, 600); v.set(sun_col=(2.2, 2.05, 1.7), wet=0.4, bg=((0.30, 0.30, 0.25), (0.44, 0.42, 0.33))); g = m.geometry(0)
    save(ROOT / f"review/{n}_turntable.jpg", grid([label(v.render([(m, g, None)], cam(c, a), c["at"], c["fov"], shadow_r=c["r"], ground=c.get("ground", True)), f"{a}") for a in range(0, 360, 45)], 4))


def wire(m, n, c):
    v = Viewer(800, 600); v.set(sun_col=(2.2, 2.05, 1.7), bg=((0.30, 0.30, 0.25), (0.44, 0.42, 0.33))); ims = []; lods = json.loads((ROOT / f"out/{n}/{n}.stats.json").read_text(encoding="utf8"))["tris"]
    for i, t in enumerate(lods):
        g = m.geometry(i); ims.append(label(v.render([(m, g, None)], cam(c, 28), c["at"], c["fov"], mode=5, wire=True, shadow_r=c["r"], ground=c.get("ground", True)), f"LOD{i}  {t} tris"))
    for i in range(len(lods)):
        ims.append(label(v.render([(m, m.geometry(i), None)], cam(c, 28), c["at"], c["fov"], shadow_r=c["r"], ground=c.get("ground", True)), f"LOD{i}"))
    save(ROOT / f"review/{n}_wire_lods.jpg", grid(ims, max(1, len(lods))))


def maps(m, n, c):
    sets = sorted({p.name[len(n) + 1:-11] for p in (ROOT / f"out/{n}").glob("*_normal.png")})
    ims = [cv2.cvtColor(cv2.resize(cv2.imread(str(ROOT / f"out/{n}/{n}_{a}_{k}.png")), (640, 640), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2RGB) for a in sets for k in ("normal", "mask")]
    save(ROOT / f"review/{n}_maps.jpg", grid(ims, 2 if len(sets) % 2 else 4))


def uv(m, n, c):
    """米制 UV：一格 10 厘米，红条每米一道、垂直于 U。红条应当横切长条形的部件。"""
    v = Viewer(1000, 750); g = m.geometry(0)
    save(ROOT / f"review/{n}_uv.jpg", grid([v.render([(m, g, None)], cam(c, a), c["at"], c["fov"], mode=4, ground=False) for a in (20, 200)], 2))


def clips(m, n, c):
    v = Viewer(720, 540); v.set(sun_col=(2.2, 2.05, 1.7), wet=0.4, bg=((0.30, 0.30, 0.25), (0.44, 0.42, 0.33)))
    for clip in m.anims:
        d = m.duration(clip); ims = [label(v.render([(m, m.geometry(1, clip, d * i / 8), None)], cam(c, 20), c["at"], c["fov"]), f"{clip} {d * i / 8:.2f}s") for i in range(8)]
        save(ROOT / f"review/{clip}.jpg", grid(ims, 4))
        fps = 30; reps = max(1, round(4 / d)); k = int(round(d * fps))
        p = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "720x540", "-r", str(fps), "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", str(ROOT / f"review/{clip}.mp4")], stdin=subprocess.PIPE)
        fr = [v.render([(m, m.geometry(1, clip, i / fps), None)], cam(c, 20), c["at"], c["fov"]).tobytes() for i in range(k)]
        for _ in range(reps):
            for f in fr:
                p.stdin.write(f)
        p.stdin.close(); p.wait()


def everything():
    """全部资产的审查图和对照图，最多两个进程同时跑。"""
    here = Path(__file__).parent; names = sorted(p.name for p in (ROOT / "out").iterdir() if p.is_dir())
    todo = [["sheet.py", n, k] for n in names for k in ("turn", "wire", "maps", "uv", "clips")] + [["compare.py", k] for k in [*(n for n in names if hasattr(importlib.import_module(f"assets.{n}"), "compare"))]]
    with ThreadPoolExecutor(2) as ex:
        return sum(ex.map(lambda a: subprocess.run([sys.executable, str(here / a[0]), *a[1:]]).returncode != 0, todo))


if __name__ == "__main__":
    if len(sys.argv) == 1:
        sys.exit(everything())
    n = sys.argv[1]; m = Model(ROOT / f"out/{n}/{n}.glb"); todo = sys.argv[2:] or ["turn", "wire", "maps", "uv", "clips"]
    for f in todo:
        globals()[f](m, n, importlib.import_module(f"assets.{n}").VIEW)
