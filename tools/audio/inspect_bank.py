"""
听不了就看：把压缩后的成品解出来，逐段量，画频谱图。

    python tools/audio/inspect_bank.py             量全部，有毛病就以非 0 退出
    python tools/audio/inspect_bank.py --draw hit_ 名字里带 hit_ 的画成一张图，存到 output/audio/sheets/

查的毛病：峰值顶到头、直流偏移、开头结尾有咔嗒、循环接缝、太短或没声、同一个声音的几个变化长得一样。
要 numpy、scipy、Pillow 和 ffmpeg。
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from scipy import fft, signal

from synth.core import SR
from synth.master import loudness

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "output" / "audio"
LOW, HIGH = 30, 16000
WORKERS = 3


@dataclass
class Clip:
    name: str
    variant: int
    is_loop: bool
    samples: np.ndarray  # (声道, n)
    after: np.ndarray  # 循环接着往下的一小段，看接缝


def read_bank() -> list[Clip]:
    index = json.loads((ROOT / "content/audio/bank.json").read_text(encoding="utf-8"))
    tapes = {name: decode(ROOT / "public/assets" / path) for name, path in index["tapes"].items()}
    clips = []
    for name, sound in index["sounds"].items():
        for i, (start, length) in enumerate(sound["clips"]):
            a, b = round(start * SR), round((start + length) * SR)
            tape = tapes[sound["tape"]]
            clips.append(Clip(name, i, sound["loop"], tape[:, a:b], tape[:, b : b + 480]))
    return clips


def decode(path: Path) -> np.ndarray:
    probe = ["ffprobe", "-v", "error", "-show_entries", "stream=channels", "-of", "csv=p=0", str(path)]
    channels = int(subprocess.run(probe, capture_output=True, check=True, text=True).stdout.strip().split(",")[0])
    command = ["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ar", str(SR), "-"]
    raw = subprocess.run(command, capture_output=True, check=True).stdout
    return np.frombuffer(raw, "<f4").reshape(-1, channels).T


def centroid(x: np.ndarray) -> float:
    """能量的重心在多少赫兹，大致就是听起来多亮。"""
    power = np.abs(fft.rfft(x.mean(axis=0), size := fft.next_fast_len(x.shape[1], real=True))) ** 2
    f = fft.rfftfreq(size, 1 / SR)
    return float(np.sum(f * power) / (np.sum(power) + 1e-12))


def bands(x: np.ndarray) -> np.ndarray:
    """三分之一倍频程的分贝谱，比两个声音像不像。"""
    size = fft.next_fast_len(max(x.shape[1], 32768), real=True)
    power = np.abs(fft.rfft(x.mean(axis=0), size)) ** 2
    f = fft.rfftfreq(size, 1 / SR)
    edges = 40 * 2 ** (np.arange(0, 26) / 3)
    return np.array([10 * np.log10(power[(f >= a) & (f < b)].mean() + 1e-9) for a, b in zip(edges[:-1], edges[1:])])


def faults(clip: Clip) -> list[str]:
    x = clip.samples
    peak = np.max(np.abs(x))
    found = []
    if peak >= 0.999:
        found.append(f"峰值 {20 * np.log10(peak):+.1f} dB，会爆")
    if peak < 0.05:
        found.append("几乎没声")
    if np.max(np.abs(x.mean(axis=1))) > 0.004:
        found.append(f"直流偏移 {np.max(np.abs(x.mean(axis=1))):.4f}")
    if clip.is_loop:
        usual = np.percentile(np.abs(np.diff(x, axis=1)), 99.9)
        seam = np.max(np.abs(clip.samples[:, 0] - clip.samples[:, -1]))
        if seam > 2.5 * usual:
            found.append(f"接缝跳了 {seam:.3f}，平时 {usual:.3f}")
        if np.max(np.abs(clip.after[:, :240] - x[:, :240])) > 0.25 * peak:
            found.append("尾巴后面接的不是开头")
    else:
        if np.max(np.abs(x[:, :3])) > 0.1 * peak or np.max(np.abs(x[:, -24:])) > 0.03 * peak:
            found.append("开头或结尾没收到 0")
    return found


def draw(clips: list[Clip], path: Path) -> None:
    from PIL import Image, ImageDraw, ImageFont

    width, height, columns = 300, 210, 6
    rows = -(-len(clips) // columns)
    sheet = Image.new("RGB", (columns * (width + 8), rows * (height + 40)), "#101014")
    pen = ImageDraw.Draw(sheet)
    font = ImageFont.load_default(13)
    for k, clip in enumerate(clips):
        x0, y0 = (k % columns) * (width + 8), (k // columns) * (height + 40)
        mono = clip.samples.mean(axis=0)
        title = f"{clip.name} {clip.variant}  {mono.size / SR:.2f}s"
        note = f"{loudness(clip.samples, clip.is_loop):.1f} LUFS  {centroid(clip.samples):.0f} Hz"
        pen.text((x0 + 4, y0 + 2), title, "#ffffff", font)
        pen.text((x0 + 4, y0 + 18), note, "#ffb04a", font)
        sheet.paste(Image.fromarray(picture(mono, width, height)), (x0, y0 + 36))
        for f in (100, 1000, 10000):
            y = y0 + 36 + int((1 - np.log(f / LOW) / np.log(HIGH / LOW)) * height)
            pen.line([(x0, y), (x0 + 6, y)], "#ffffff")
    path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(path)


def picture(x: np.ndarray, width: int, height: int) -> np.ndarray:
    """横轴时间，纵轴频率取对数，亮度是分贝，底下 70 dB 全黑。"""
    x = np.pad(x, (1024, 1024))
    _, _, z = signal.stft(x, SR, nperseg=2048, noverlap=2048 - max(32, x.size // (width * 2)))
    level = 20 * np.log10(np.abs(z) + 1e-7)
    f = np.exp(np.linspace(np.log(HIGH), np.log(LOW), height))
    rows = np.clip(f / (SR / 2048), 0, level.shape[0] - 1.01)
    columns = np.linspace(0, level.shape[1] - 1, width).astype(int)
    low = rows.astype(int)
    part = (rows - low)[:, None]
    image = level[low][:, columns] * (1 - part) + level[low + 1][:, columns] * part
    shade = np.clip((image - image.max() + 70) / 70, 0, 1)
    red, green, blue = np.clip(shade * 2.2, 0, 1), np.clip(shade * 2.2 - 0.8, 0, 1), np.clip(0.5 - np.abs(shade - 0.3) * 1.6, 0, 1)
    return (np.stack([red, green, np.maximum(blue, np.clip(shade * 3 - 2, 0, 1))], axis=-1) * 255).astype(np.uint8)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--draw", help="名字里带这几个字的画成图")
    args = parser.parse_args()
    clips = read_bank()
    if args.draw is not None:
        chosen = [clip for clip in clips if args.draw in clip.name]
        draw(chosen, OUT / "sheets" / f"{args.draw or 'all'}.png")
        print(f"{len(chosen)} 段，存到 output/audio/sheets/{args.draw or 'all'}.png")
        return
    groups = [[clip for clip in clips if clip.name == name] for name in dict.fromkeys(clip.name for clip in clips)]
    with ProcessPoolExecutor(WORKERS) as pool:
        reports = list(pool.map(report, groups, chunksize=4))
    for line, found in reports:
        print(line + "".join(f"\n    ！{fault}" for fault in found))
    bad = sum(len(found) for _, found in reports)
    print(f"共 {len(clips)} 段，{bad} 处毛病")
    sys.exit(1 if bad else 0)


def report(group: list[Clip]) -> tuple[str, list[str]]:
    """同一个声音的几个变化：一行数字，和找到的毛病。"""
    found = [f"第 {clip.variant} 段：{fault}" for clip in group for fault in faults(clip)]
    # 一长片噪声的平均频谱本来就差不多，只比短的
    if group[0].samples.shape[1] < 1.6 * SR:
        spectra = [bands(clip.samples) for clip in group]
        pairs = [(i, j) for i in range(len(group)) for j in range(i)]
        close = [(i, j) for i, j in pairs if np.mean(np.abs(spectra[i] - spectra[j])) < 0.8]
        found += [f"第 {i} 段和第 {j} 段太像" for i, j in close]
    levels = [loudness(clip.samples, clip.is_loop) for clip in group]
    peaks = [20 * np.log10(np.max(np.abs(clip.samples))) for clip in group]
    length = np.mean([clip.samples.shape[1] for clip in group]) / SR
    bright = np.mean([centroid(clip.samples) for clip in group])
    line = (
        f"{group[0].name:22s} ×{len(group):<3d} {length:6.2f} 秒  {min(levels):6.1f}…{max(levels):5.1f} LUFS"
        f"  峰 {max(peaks):5.1f} dB  重心 {bright:6.0f} Hz"
    )
    return line, found


if __name__ == "__main__":
    main()
