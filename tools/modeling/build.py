"""一条命令重新生成全部资产：tools/venv/Scripts/python build.py [资产名...] [--fast] [--no-bake]"""
import argparse
import importlib
import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "src"))
sys.stdout.reconfigure(encoding="utf8")
ALL = sorted(p.stem for p in (ROOT / "src/assets").glob("[a-z]*.py"))

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("assets", nargs="*"); ap.add_argument("--fast", action="store_true", help="不做两倍超采样、16 次射线，调形体时用")
    ap.add_argument("--no-bake", action="store_true", help="只重做网格、骨骼、动作，沿用上次的贴图"); a = ap.parse_args(); names = a.assets or ALL
    if len(names) == 1:
        from pipeline import assemble
        print(names[0]); assemble.build(importlib.import_module(f"assets.{names[0]}").make(), ss=1 if a.fast else 2, spp=16 if a.fast else 64, bake=not a.no_bake)
    else:                                       # 每件一个进程，最多两件同时跑
        flags = [f for f, on in (("--fast", a.fast), ("--no-bake", a.no_bake)) if on]; todo = list(names); run = []; bad = 0; t = time.time()
        while todo or run:
            while todo and len(run) < 2:
                run.append(subprocess.Popen([sys.executable, __file__, todo.pop(0), *flags]))
            for p in run[:]:
                if p.poll() is not None:
                    run.remove(p); bad += p.returncode != 0
            time.sleep(0.2)
        print(f"全部完成，用时 {time.time() - t:.0f} 秒，失败 {bad} 件"); sys.exit(bad)
