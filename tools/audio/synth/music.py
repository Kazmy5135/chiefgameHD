"""
音乐，很少。小酒馆的慢低音：一把立式贝斯，一副刷子鼓，别的什么都没有。
旧王战不是曲子，是几层对着同一个心跳的低频，越打层越多。都按小节写，首尾自己接上。
"""

from __future__ import annotations

import numpy as np

from .core import Rng, SR, band, bar, body, count, decay, env, noise, plate, room, slips, strike, tap, through, wander
from .registry import looped_exact

# ---- 酒馆 ----

BEAT = 60 / 58
BARS = 12
# 摇摆的后半拍落在三连音的第三个上
SWING = 2 / 3

E1 = 41.203


def note(semitones: int) -> float:
    return E1 * 2 ** (semitones / 12)


def pluck(rng: Rng, frequency: float, seconds: float, strength: float) -> np.ndarray:
    """
    立式贝斯拨一下：一排衰减的谐波。拨在弦的五分之一处；高的先没，第二三个谐波后起，就是那声「嗡——」。
    起头指肚蹭弦，琴箱闷响一下；音头略高，马上落准。
    """
    t = np.arange(count(seconds)) / SR
    glide = frequency * (1 + 0.012 * np.exp(-t / 0.035))
    phase = 2 * np.pi * np.cumsum(glide) / SR
    out = np.zeros(t.size)
    for k in range(1, 26):
        f = k * frequency * np.sqrt(1 + 0.00012 * k * k)
        if f > 3200:
            break
        level = abs(np.sin(np.pi * k * 0.19)) / k**1.05 * np.exp(-f / (520 + 500 * strength))
        t60 = 3.4 * (100 / (100 + f)) ** 0.75 + 0.12
        growth = 1 - 0.75 * np.exp(-t / 0.13) if k in (2, 3, 4) else 1
        out += level * growth * np.sin(phase * f / frequency + rng.uniform(-0.3, 0.3)) * 10 ** (-3 * t / t60)
    finger = band(noise(rng, 0.03, -2), 180, 1500) * decay(0.03, 0.025, 0.004)
    box = body(rng, np.array([62.0, 98, 128, 196, 247]), 0.14, 0.25, -4)
    knock = through(tap(rng, 6), box)
    out[: finger.size] += finger / np.max(np.abs(finger)) * 0.07 * strength
    out[: knock.size] += knock / np.max(np.abs(knock)) * 0.16 * strength
    return out * np.minimum(t / 0.004, 1) * strength


# 每小节：(第几拍, 离 E1 几个半音, 多重)。E 小调，走得很慢，留很多空
LINE = (
    ((0, 0, 1.0), (2, 7, 0.7), (3 + SWING, 10, 0.5)),
    ((0, 12, 0.85), (2, 10, 0.6), (3, 7, 0.7)),
    ((0, 5, 0.95), (2, 12, 0.6), (3 + SWING, 8, 0.45)),
    ((0, 7, 0.9), (1 + SWING, 7, 0.35), (2, 3, 0.7), (3, 2, 0.7)),
    ((0, 0, 1.0), (2 + SWING, 3, 0.5), (3, 5, 0.65)),
    ((0, 8, 0.9), (2, 3, 0.65), (3 + SWING, 6, 0.4)),
    ((0, 7, 0.95), (2, 11, 0.6), (3, 14, 0.55)),
    ((0, 12, 0.8), (1 + SWING, 7, 0.4), (3, -1, 0.6)),
    ((0, 0, 1.0), (3, 10, 0.55)),
    ((0, 5, 0.9), (2, 8, 0.6), (3 + SWING, 12, 0.45)),
    ((0, 6, 0.85), (2, 7, 0.75), (3, 11, 0.55)),
    ((0, 0, 1.0), (3 + SWING, 7, 0.35)),
)


def place(out: np.ndarray, x: np.ndarray, at: float, left: float = 1.0, right: float = 1.0) -> None:
    """放在第几秒；超出一轮的尾巴绕回开头，循环就接上了。"""
    n = out.shape[1]
    index = (int(at * SR) + np.arange(x.size)) % n
    np.add.at(out[0], index, x * left)
    np.add.at(out[1], index, x * right)


def brush_swirl(rng: Rng, seconds: float) -> np.ndarray:
    """刷子在鼓皮上画半圈。"""
    x = band(noise(rng, seconds, -1.5), 900, 8500)
    return x * env([(0, 0.05), (seconds * 0.55, 1), (seconds, 0.05)], seconds)


def brush_tap(rng: Rng) -> np.ndarray:
    skin = body(rng, np.array([186.0, 291, 402, 518, 640]), 0.1, 0.16, -4)
    wires = band(noise(rng, 0.16, 0), 1800, 9500) * decay(0.16, 0.13, 0.004)
    tapped = through(tap(rng, 2), skin)
    return wires + fit_to(tapped / np.max(np.abs(tapped)), wires.size) * 0.7


def fit_to(x: np.ndarray, n: int) -> np.ndarray:
    return np.pad(x, (0, max(0, n - x.size)))[:n]


@looped_exact("music", "tavern")
def tavern(rng: Rng) -> np.ndarray:
    seconds = BARS * 4 * BEAT
    out = np.zeros((2, count(seconds)))
    late = lambda: rng.uniform(0.002, 0.016)
    for i, line in enumerate(LINE):
        for beat, pitch, strength in line:
            strength *= rng.uniform(0.92, 1.05)
            place(out, pluck(rng, note(pitch), 3.6, strength) * 0.9, (i * 4 + beat) * BEAT + late(), 1.0, 0.92)
    ride = strike(rng, bar(rng, 2900, 7), 1.1, 0.2, -1)
    ride /= np.max(np.abs(ride))
    for beat in range(BARS * 4):
        swirl = brush_swirl(rng, BEAT * 0.98)
        place(out, swirl / np.max(np.abs(swirl)) * 0.035 * rng.uniform(0.8, 1.1), beat * BEAT, 0.8, 1.0)
        if beat % 2 == 1:
            place(out, brush_tap(rng) * 0.045 * rng.uniform(0.85, 1.1), beat * BEAT + late(), 0.75, 1.0)
        if beat % 4 == 3:
            place(out, brush_tap(rng) * 0.018, (beat + SWING) * BEAT + late(), 0.75, 1.0)
        if beat % 8 == 0:
            place(out, ride * 0.012, beat * BEAT + late(), 1.0, 0.55)
    # 小屋子的一点回声，也绕回去
    small = room(rng, 0.7, 0.6, 0.3, stereo=True)
    size = out.shape[1]
    tail = np.fft.irfft(np.fft.rfft(out) * np.fft.rfft(small, size), size)
    return out + tail / np.max(np.abs(tail)) * np.max(np.abs(out)) * 0.13


# ---- 旧王 ----

PULSE = 60 / 52
PULSES = 24


def grid(marks: list[tuple[float, float]], grain: np.ndarray) -> np.ndarray:
    out = np.zeros((2, count(PULSE * PULSES)))
    for beat, strength in marks:
        place(out, grain * strength, beat * PULSE)
    return out


@looped_exact("music", "king_pulse_low")
def king_pulse_low(rng: Rng) -> np.ndarray:
    """第一层：很低的心跳，咚—咚，中间空着。"""
    t = np.arange(count(1.0)) / SR
    f = 38 + 34 * np.exp(-t / 0.05)
    hit = np.sin(2 * np.pi * np.cumsum(f) / SR) * decay(1.0, 0.85, 0.006)
    # 小喇叭放不出 40 赫兹，掺一点谐波，听得见拍子
    hit = np.tanh(hit * 2.2) * 0.7
    marks = [(b, 1.0) for b in range(0, PULSES, 2)] + [(b + 0.36, 0.55) for b in range(0, PULSES, 2)]
    return grid(marks, hit)


@looped_exact("music", "king_drone")
def king_drone(rng: Rng) -> np.ndarray:
    """第二层：贝斯弓拉的长音，擦着弦，两根差半音，慢慢打架。"""
    seconds = PULSE * PULSES
    n = count(seconds)
    out = np.zeros((2, n))
    for channel, detune in enumerate((1.0, 1.0035)):
        for root, level in ((E1, 1.0), (E1 * 2 ** (1 / 12), 0.5), (E1 * 1.5, 0.4)):
            # 频率取整到一轮里正好整数圈，首尾才接得上
            for k in range(1, 15):
                f = round(root * detune * k * seconds) / seconds
                swell = 0.6 + 0.4 * np.sin(2 * np.pi * rng.integers(1, 5) * np.arange(n) / n + rng.uniform(0, 6.28))
                out[channel] += level / k**1.25 * swell * np.sin(2 * np.pi * f * np.arange(n) / SR + rng.uniform(0, 6.28))
    # 弓到头换一下，正好落在绕回去的地方：压缩会让两头对不齐，声音小就听不见
    turn = np.minimum(np.arange(n), n - np.arange(n)) / SR
    bow = 1 - 0.92 * np.exp(-((turn / 0.5) ** 2))
    grit = band(noise(rng, seconds + 1, -2), 120, 900) * wander(rng, seconds + 1, 6, 0.3, 1)
    ramp = np.linspace(0, 1, SR)
    loop = grit[:n].copy()
    loop[:SR] = loop[:SR] * np.sqrt(ramp) + grit[n : n + SR] * np.sqrt(1 - ramp)
    return (out / np.max(np.abs(out)) + loop / np.max(np.abs(loop)) * 0.16) * bow


@looped_exact("music", "king_iron")
def king_iron(rng: Rng) -> np.ndarray:
    """第三层：远处有人抡铁，隔两拍一下，偶尔拖一声钢缆。"""
    iron = strike(rng, plate(rng, 88, 60, 1.5, 4200), 1.0, 2.2, -3)
    iron /= np.max(np.abs(iron))
    skin = strike(rng, np.array([64.0, 101, 143, 196, 251]), 0.5, 7, -4)
    skin /= np.max(np.abs(skin))
    cable = through(slips(rng, 1.6, [(0, 12), (1.6, 34)], 0.5), body(rng, plate(rng, 130, 40, 2, 3600), 0.5, 0.7, -2))
    cable *= env([(0, 0.1), (1.2, 1), (cable.size / SR, 0)], cable.size / SR)[: cable.size]
    out = grid([(b, 0.55) for b in range(1, PULSES, 2)], iron)
    out += grid([(b + off, 0.8 * s) for b in range(PULSES) for off, s in ((0, 1.0), (0.5, 0.55), (0.75, 0.4))], skin)
    out += grid([(5.2, 0.35), (17.2, 0.4)], cable / np.max(np.abs(cable)))
    small = room(rng, 1.8, 1.5, 0.5, stereo=True)
    tail = np.fft.irfft(np.fft.rfft(out) * np.fft.rfft(small, out.shape[1]), out.shape[1])
    return out + tail / np.max(np.abs(tail)) * np.max(np.abs(out)) * 0.3
