"""调用 Sculta：把公用件库、目录共用文件和部件脚本拼起来，低模高模各求值一次。"""
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .places import ROOT
from .places import SCULTA_DEV as DEV
from .places import SCULTA_EXE as EXE
from .slots import slot

SRC = ROOT / "src" / "sculta"
# 发布版 0.4.7 没有平滑布尔（文档里写了，程序里没有）。脚本第一行写 `#! dev` 就改用源码库自带的 0.4.8-dev wasm（DEV）。
QUALITY = {"lo": "L = 1\nHI = 0\nSG = 12\nDR = 0.1\n", "hi": "L = 3\nHI = 1\nSG = 32\nDR = 1.0\n"}
# 低模在每个 mat() 后面自动接上展 UV；要自己控制接缝的部件，在脚本里写明 unwrap 就不会再加。
UNWRAP = " | unwrap(angle=66, margin=0.004)"


def _flags(text):
    """脚本开头的 `#!` 行：`#! dev` 用开发版程序，`#! use 名字` 引用公用库。可以写几行。"""
    out = {}
    for line in text.splitlines():
        if not line.startswith("#!"):
            break
        k, *v = line[2:].split(); out.setdefault(k, []).extend(v)
    return out


def _source(path, quality):
    shared = "".join(p.read_text(encoding="utf8") + "\n" for p in sorted(path.parent.glob("_*.sculta")))
    body = path.read_text(encoding="utf8")
    for lib in _flags(body).get("use", []):          # `#! use wood` 引用 lib_wood.sculta
        shared = (SRC / f"lib_{lib}.sculta").read_text(encoding="utf8") + "\n" + shared
    if quality == "lo":
        body = re.sub(r'(\| mat\("[^"]+"[^)]*\))(?!\s*\| unwrap)', r"\1" + UNWRAP, body)
    return QUALITY[quality] + (SRC / "lib.sculta").read_text(encoding="utf8") + "\n" + shared + body


def run(path, quality, work):
    out = work / f"{path.stem}.{quality}.glb"; src = work / f"{path.stem}.{quality}.sculta"
    log = work / f"{path.stem}.{quality}.txt"; text = _source(path, quality)
    if out.exists() and log.exists() and src.exists() and src.read_text(encoding="utf8") == text:
        return out                       # 脚本没变就用上次的结果
    log.unlink(missing_ok=True); src.write_text(text, encoding="utf8", newline="\n")
    dev = "dev" in _flags(path.read_text(encoding="utf8"))
    cmd = (["node", str(DEV)] if dev else [str(EXE)]) + ["eval", "--strict", "--scene", "--out", str(out), str(src)]
    with slot("sculta"):
        r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf8", errors="replace")
    if r.returncode:
        raise RuntimeError(f"Sculta 求值失败 {path.name} ({quality})：\n{r.stdout[-1500:]}{r.stderr[-1500:]}")
    log.write_text(r.stdout, encoding="utf8")
    return out


def build(asset, work, jobs=4):
    """返回 {'lo': [glb...], 'hi': [glb...]}。"""
    work.mkdir(parents=True, exist_ok=True)
    scripts = sorted(p for p in (SRC / asset).glob("*.sculta") if not p.name.startswith("_"))
    with ThreadPoolExecutor(jobs) as ex:
        fut = {q: [ex.submit(run, p, q, work) for p in scripts] for q in QUALITY}
        return {q: [f.result() for f in fs] for q, fs in fut.items()}
