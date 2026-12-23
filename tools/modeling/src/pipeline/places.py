"""外部东西在哪：Sculta、引擎、效果图。先看环境变量，再看根目录的 paths.local.json（不进仓库）。

paths.local.json 里写同样的名字，路径可以相对本目录：{"SCULTA_EXE": "../sculta/sculta.exe"}"""
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
_file = ROOT / "paths.local.json"
_local = json.loads(_file.read_text(encoding="utf8")) if _file.exists() else {}


def place(name, default):
    """没配也不报错，返回默认位置；真用到时自然会说找不到哪个文件。"""
    return (ROOT / os.environ.get(name, _local.get(name, default))).resolve()


SCULTA_EXE = place("SCULTA_EXE", "tools/sculta/sculta.exe")
SCULTA_DEV = place("SCULTA_DEV", "tools/sculta/src/bin/sculta.mjs")
# 本目录在引擎仓库的 tools/modeling 里时，引擎就是往上两层
ENGINE = place("CHIEF_ENGINE", "../..")
# 效果图不进仓库
CONCEPT = place("CHIEFGAME_CONCEPT_DIR", "concept")
