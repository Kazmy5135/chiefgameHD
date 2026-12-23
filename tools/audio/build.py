"""
合成全部声音，压成几条 Opus 长带，写出每一段在哪。

    python tools/audio/build.py              全部
    python tools/audio/build.py --only hit_  只重做名字里带 hit_ 的，其余用上次的

产物：public/assets/audio/<带>.ogg 和 content/audio/bank.json。要 numpy、scipy 和 ffmpeg。
同样的脚本每次做出来的波形一样；没改过的声音从 output/audio/cache 里直接拿。
"""

from __future__ import annotations

import argparse
import ast
import hashlib
import json
import subprocess
from concurrent.futures import ProcessPoolExecutor
from functools import cache
from pathlib import Path

import numpy as np

from synth import SOUNDS, load_all
from synth.core import SR, count
from synth.master import finish
from synth.registry import Sound

ROOT = Path(__file__).resolve().parents[2]
CACHE = ROOT / "output" / "audio" / "cache"
ASSETS = ROOT / "public" / "assets" / "audio"
INDEX = ROOT / "content" / "audio" / "bank.json"
# 机器大家共用，别占满
WORKERS = 3
# 两段之间空开这么久，压缩时才不会互相渗；循环的两头多录这么久，按中间那段绕
GAP = 0.08
BITRATE = {1: "72k", 2: "112k"}


SYNTH = Path(__file__).parent / "synth"


@cache
def shared_source() -> bytes:
    return b"".join((SYNTH / f"{part}.py").read_bytes() for part in ("core", "registry", "master"))


@cache
def functions(module: str) -> dict[str, tuple[str, set[str]]]:
    """一个模块里每个函数的源码，和它提到的名字。"""
    source = (SYNTH / f"{module}.py").read_text(encoding="utf-8")
    tops = [node for node in ast.parse(source).body if isinstance(node, (ast.FunctionDef, ast.Assign))]
    found = {}
    for node in tops:
        name = node.name if isinstance(node, ast.FunctionDef) else ast.unparse(node.targets[0])
        mentioned = {part.id for part in ast.walk(node) if isinstance(part, ast.Name)}
        found[name] = (ast.unparse(node), mentioned)
    return found


def recipe(sound: Sound) -> str:
    """源码的摘要：底层改了全部重做，不然只重做改过的那个函数，和用到它的。"""
    known = functions(sound.module)
    needed, queue = {sound.function}, [sound.function]
    while queue:
        for name in known[queue.pop()][1] & known.keys() - needed:
            needed.add(name)
            queue.append(name)
    own = "".join(known[name][0] for name in sorted(needed))
    return hashlib.sha1(shared_source() + own.encode()).hexdigest()[:12]


def render(job: tuple[str, int, str]) -> tuple[str, int, np.ndarray]:
    name, variant, key = job
    load_all()
    path = CACHE / f"{name}_{variant}_{key}.npy"
    if path.exists():
        return name, variant, np.load(path)
    sound = SOUNDS[name]
    clip = finish(sound.render(variant), sound.is_loop).astype(np.float32)
    for old in CACHE.glob(f"{name}_{variant}_*.npy"):
        old.unlink()
    np.save(path, clip)
    return name, variant, clip


def pack(clips: dict[tuple[str, int], np.ndarray]) -> dict:
    """同一组、同样声道数的接成一条带。"""
    tapes: dict[str, list[np.ndarray]] = {}
    lengths: dict[str, int] = {}
    sounds: dict[str, dict] = {}
    gap = count(GAP)
    for (name, _), clip in clips.items():
        sound = SOUNDS[name]
        channels = np.atleast_2d(clip)
        tape = sound.bank + ("_wide" if channels.shape[0] == 2 else "")
        pieces = tapes.setdefault(tape, [])
        if sound.is_loop:
            pieces.append(np.concatenate([channels[:, -gap:], channels, channels[:, :gap]], axis=1))
        else:
            pieces.append(np.pad(channels, ((0, 0), (gap, gap))))
        start = lengths.get(tape, 0) + gap
        lengths[tape] = start + channels.shape[1] + gap
        entry = sounds.setdefault(name, {"tape": tape, "loop": sound.is_loop, "clips": []})
        entry["clips"].append([round(start / SR, 5), round(channels.shape[1] / SR, 5)])
    ASSETS.mkdir(parents=True, exist_ok=True)
    for old in ASSETS.glob("*.ogg"):
        if old.stem not in tapes:
            old.unlink()
    for tape, pieces in tapes.items():
        encode(np.concatenate(pieces, axis=1), ASSETS / f"{tape}.ogg")
    return {"tapes": {t: f"audio/{t}.ogg" for t in sorted(tapes)}, "sounds": dict(sorted(sounds.items()))}


def encode(x: np.ndarray, path: Path) -> None:
    command = ["ffmpeg", "-y", "-v", "error", "-f", "f32le", "-ar", str(SR), "-ac", str(x.shape[0]), "-i", "-"]
    command += ["-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact", "-c:a", "libopus"]
    command += ["-b:a", BITRATE[x.shape[0]], "-application", "audio", str(path)]
    subprocess.run(command, input=x.T.astype("<f4").tobytes(), check=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", help="只重做名字里带这几个字的")
    args = parser.parse_args()
    load_all()
    CACHE.mkdir(parents=True, exist_ok=True)
    if args.only:
        for path in CACHE.glob("*.npy"):
            if args.only in path.name:
                path.unlink()
    jobs = [(s.name, i, recipe(s)) for s in SOUNDS.values() for i in range(s.variants)]
    with ProcessPoolExecutor(WORKERS) as pool:
        clips = {(name, i): clip for name, i, clip in pool.map(render, jobs, chunksize=2)}
    index = pack(clips)
    INDEX.parent.mkdir(parents=True, exist_ok=True)
    INDEX.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    subprocess.run(f'npx prettier --write "{INDEX}" --log-level warn', cwd=ROOT, check=True, shell=True)
    size = sum(path.stat().st_size for path in ASSETS.glob("*.ogg")) / 1e6
    length = sum(clip.shape[-1] for clip in clips.values()) / SR
    print(f"{len(SOUNDS)} 个声音，{len(clips)} 段，{length:.0f} 秒，{size:.2f} MB")


if __name__ == "__main__":
    main()
