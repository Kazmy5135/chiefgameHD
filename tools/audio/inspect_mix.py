"""
量 mixdown.ts 混出来的整段：每秒多响、多亮，有没有顶到头、断掉、直流；画一张长频谱图，上面叠响度线。

    python tools/audio/inspect_mix.py weather     出图到 output/audio/mix/weather.png
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.io import wavfile

from inspect_bank import centroid, picture
from synth.core import SR
from synth.master import weighted

FOLDER = Path(__file__).resolve().parents[2] / "output" / "audio" / "mix"
WIDTH_PER_SECOND = 18
HEIGHT = 260


def main() -> None:
    bad = False
    for name in sys.argv[1:] or sorted(path.stem for path in FOLDER.glob("*.wav")):
        x = wavfile.read(FOLDER / f"{name}.wav")[1].T.astype(np.float64) / 32768
        seconds = x.shape[1] // SR
        power = np.sum(weighted(x) ** 2, axis=0)
        levels = [loud(power[i * SR : (i + 1) * SR]) for i in range(seconds)]
        bright = [centroid(x[:, i * SR : (i + 1) * SR]) for i in range(seconds)]
        for i in range(0, seconds, 10):
            row = "  ".join(f"{level:5.0f}/{f / 1000:3.1f}k" for level, f in zip(levels[i : i + 10], bright[i : i + 10]))
            print(f"{name} {i:4d} 秒  {row}")
        peak = 20 * np.log10(np.max(np.abs(x)) + 1e-9)
        clipped = int(np.sum(np.abs(x) > 0.9995))
        offset = float(np.max(np.abs(x.mean(axis=1))))
        print(f"{name}：整段 {loud(power):.1f} LUFS，峰值 {peak:.1f} dB，顶到头 {clipped} 个采样，直流 {offset:.5f}")
        bad |= clipped > 0 or offset > 0.002
        draw(x.mean(axis=0), levels, FOLDER / f"{name}.png")
    sys.exit(bad)


def loud(power: np.ndarray) -> float:
    return -0.691 + 10 * np.log10(np.mean(power) + 1e-9)


def draw(mono: np.ndarray, levels: list[float], path: Path) -> None:
    width = len(levels) * WIDTH_PER_SECOND
    image = Image.fromarray(picture(mono, width, HEIGHT))
    pen = ImageDraw.Draw(image)
    font = ImageFont.load_default(11)
    # 从 -60 到 0 LUFS 占满高度
    line = [((i + 0.5) * WIDTH_PER_SECOND, -level / 60 * HEIGHT) for i, level in enumerate(levels)]
    pen.line(line, "#7fd4ff", 2)
    for i in range(0, len(levels), 5):
        pen.line([(i * WIDTH_PER_SECOND, HEIGHT - 6), (i * WIDTH_PER_SECOND, HEIGHT)], "#ffffff")
        pen.text((i * WIDTH_PER_SECOND + 2, HEIGHT - 16), str(i), "#ffffff", font)
    image.save(path)


if __name__ == "__main__":
    main()
