"""合成声音的基本零件。全部是 numpy 数组：单声道 (n,)，立体声 (2, n)，48 kHz，浮点。

声音分两半：激励（敲、刮、喷、气流）和共鸣（铁板、水箱、喉咙）。金属用一排各自衰减的
正弦当共鸣，拿激励去卷积；水是一颗颗往上滑的气泡；会变的滤波在短时频谱上乘一张时变的包络。
"""

from __future__ import annotations

from typing import Callable, Sequence

import numpy as np
from scipy import fft, signal

SR = 48000
Curve = Sequence[tuple[float, float]]
Rng = np.random.Generator


def count(seconds: float) -> int:
    return max(1, int(round(seconds * SR)))


def clock(seconds: float) -> np.ndarray:
    return np.arange(count(seconds)) / SR


def db(value: float) -> float:
    return 10 ** (value / 20)


def curve(points: Curve, seconds: float) -> np.ndarray:
    """折线。写频率、比例这类量。"""
    at, values = zip(*points)
    return np.interp(clock(seconds), at, values)


def env(points: Curve, seconds: float) -> np.ndarray:
    """音量包络：按分贝插值，听起来才是匀着变的；0 当作 -70 dB。"""
    at, values = zip(*points)
    level = 20 * np.log10(np.maximum(values, 10 ** (-70 / 20)))
    shape = 10 ** (np.interp(clock(seconds), at, level) / 20)
    return np.where(shape <= 10 ** (-69.5 / 20), 0, shape)


def decay(seconds: float, t60: float, attack: float = 0.001) -> np.ndarray:
    t = clock(seconds)
    return np.minimum(t / max(attack, 1e-5), 1) * 10 ** (-3 * np.maximum(t - attack, 0) / t60)


def fit(x: np.ndarray, seconds: float) -> np.ndarray:
    n = count(seconds)
    if x.shape[-1] >= n:
        return x[..., :n]
    return np.concatenate([x, np.zeros((*x.shape[:-1], n - x.shape[-1]))], axis=-1)


def mix(*layers: tuple[np.ndarray, float] | tuple[np.ndarray, float, float]) -> np.ndarray:
    """几层叠起来：(声音, 分贝) 或 (声音, 分贝, 从第几秒开始)。各层先按自己的峰值归一。"""
    placed = [(layer[0], layer[1], layer[2] if len(layer) > 2 else 0.0) for layer in layers]
    n = max(int(round(at * SR)) + x.shape[-1] for x, _, at in placed)
    stereo = any(x.ndim == 2 for x, _, _ in placed)
    out = np.zeros((2, n) if stereo else n)
    for x, gain, at in placed:
        start = int(round(at * SR))
        out[..., start : start + x.shape[-1]] += x / (np.max(np.abs(x)) + 1e-12) * db(gain)
    return out


# ---- 噪声和滤波 ----


def noise(rng: Rng, seconds: float, tilt: float = 0.0, channels: int = 1) -> np.ndarray:
    """tilt 是每倍频程几分贝：0 白，-3 粉，-6 棕。"""
    n = count(seconds)
    size = fft.next_fast_len(n, real=True)
    spectrum = fft.rfft(rng.standard_normal((channels, size)))
    f = np.maximum(fft.rfftfreq(size, 1 / SR), 20)
    out = fft.irfft(spectrum * (f / 1000) ** (tilt / 6.0206), size)[:, :n]
    out /= np.std(out) + 1e-12
    return out[0] if channels == 1 else out


def band(x: np.ndarray, low: float | None, high: float | None, order: int = 2) -> np.ndarray:
    if low and high:
        sos = signal.butter(order, [low, high], "bandpass", fs=SR, output="sos")
    elif low:
        sos = signal.butter(order, low, "highpass", fs=SR, output="sos")
    else:
        sos = signal.butter(order, high, "lowpass", fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=-1)


def wander(rng: Rng, seconds: float, rate: float, low: float, high: float) -> np.ndarray:
    """慢慢乱走的量，每秒大约变 rate 次。"""
    knots = max(4, int(seconds * rate) + 4)
    t = np.linspace(0, knots - 1, count(seconds))
    values = rng.uniform(low, high, knots)
    i = np.minimum(t.astype(int), knots - 2)
    s = t - i
    s = s * s * (3 - 2 * s)
    return values[i] * (1 - s) + values[i + 1] * s


FRAME = 1024
HOP = 256


def shape_spectrum(x: np.ndarray, gain: Callable[[np.ndarray, np.ndarray], np.ndarray]) -> np.ndarray:
    """时变滤波：gain(频率列, 时间行) 给出每个时频点的倍数。"""
    n = x.shape[-1]
    f, t, z = signal.stft(x, SR, nperseg=FRAME, noverlap=FRAME - HOP)
    _, out = signal.istft(z * gain(f[:, None], t[None, :]), SR, nperseg=FRAME, noverlap=FRAME - HOP)
    return fit(out, n / SR)


def sweep(x: np.ndarray, center: Curve, octaves: float | Curve) -> np.ndarray:
    """跟着 center 走的带通，octaves 是半宽。"""
    width = [(0.0, octaves)] if isinstance(octaves, (int, float)) else octaves

    def gain(f: np.ndarray, t: np.ndarray) -> np.ndarray:
        c = np.interp(t, *zip(*center))
        w = np.interp(t, *zip(*width))
        return np.exp(-0.5 * (np.log2(np.maximum(f, 10) / c) / w) ** 2)

    return shape_spectrum(x, gain)


def saturate(x: np.ndarray, drive: float) -> np.ndarray:
    peak = np.max(np.abs(x)) + 1e-12
    return np.tanh(x / peak * drive) / np.tanh(drive)


# ---- 一颗颗撒 ----


def scatter(seconds: float, times: np.ndarray, gains: np.ndarray, grain: np.ndarray) -> np.ndarray:
    """在 times 秒处各放一颗 grain。gains 是 (k,) 或 (2, k)，后者带左右。"""
    n = count(seconds)
    at = np.clip((times * SR).astype(int), 0, n - 1)
    gains = np.atleast_2d(gains)
    train = np.zeros((gains.shape[0], n))
    for channel, row in enumerate(gains):
        np.add.at(train[channel], at, row)
    out = signal.oaconvolve(train, np.atleast_2d(grain), axes=-1)[:, :n]
    return out[0] if out.shape[0] == 1 else out


def moments(rng: Rng, seconds: float, rate: float | Curve) -> np.ndarray:
    """随机的时刻，平均每秒 rate 个；rate 可以随时间变。"""
    if isinstance(rate, (int, float)):
        rate = [(0, rate), (seconds, rate)]
    grid = np.linspace(0, seconds, 2000)
    density = np.interp(grid, *zip(*rate))
    total = np.trapezoid(density, grid)
    cumulative = np.concatenate([[0], np.cumsum((density[1:] + density[:-1]) / 2 * np.diff(grid))])
    k = rng.poisson(total)
    return np.sort(np.interp(rng.uniform(0, total, k), cumulative, grid))


def sizes(rng: Rng, k: int, spread_db: float = 8) -> np.ndarray:
    """大小不一：多数小，偶尔一个大的。"""
    return 10 ** (rng.normal(0, spread_db, k) / 20)


def pan(rng: Rng, gains: np.ndarray, width: float = 1.0) -> np.ndarray:
    angle = (rng.uniform(-width, width, gains.size) + 1) * np.pi / 4
    return np.stack([np.cos(angle), np.sin(angle)]) * gains


# ---- 金属和木头：一排衰减的正弦 ----


def plate(rng: Rng, lowest: float, total: int, aspect: float = 1.7, highest: float = 11000) -> np.ndarray:
    """铁板的固有频率：越往上越密，不成倍数。"""
    m, n = np.meshgrid(np.arange(1, 26), np.arange(0, 26))
    f = np.sort((m**2 + n**2 / aspect).ravel()).astype(float)
    f = f / f[0] * lowest
    f = f[f < highest][: total * 3]
    if f.size > total:
        f = np.sort(np.concatenate([f[:6], rng.choice(f[6:], total - 6, replace=False)]))
    return f * rng.uniform(0.97, 1.03, f.size)


def bar(rng: Rng, lowest: float, total: int, highest: float = 14000) -> np.ndarray:
    """细长条、链环、钩子：频率隔得开，叮。"""
    k = np.arange(total)
    f = lowest * np.where(k == 0, 1, ((2 * k + 3) / 3.0112) ** 2)
    f = f[f < highest]
    return f * rng.uniform(0.985, 1.015, f.size)


def body(
    rng: Rng, modes: np.ndarray, t60: float, seconds: float, bright: float = -3, damping: float = 0.5
) -> np.ndarray:
    """共鸣体的脉冲响应。t60 是最低那个频率衰减 60 dB 的秒数，越高越短；bright 是每倍频程几分贝。"""
    t = clock(seconds)
    ratio = modes / modes[0]
    lengths = t60 * ratio**-damping
    amps = ratio ** (bright / 6.0206) * rng.uniform(0.4, 1.0, modes.size)
    phases = rng.uniform(0, 2 * np.pi, modes.size)
    out = np.zeros(t.size)
    for f, length, amp, phase in zip(modes, lengths, amps, phases):
        k = min(t.size, count(length * 1.3))
        out[:k] += amp * np.sin(2 * np.pi * f * t[:k] + phase) * 10 ** (-3 * t[:k] / length)
    return out


def through(x: np.ndarray, response: np.ndarray) -> np.ndarray:
    if x.ndim != response.ndim:
        x, response = np.atleast_2d(x), np.atleast_2d(response)
    return signal.oaconvolve(x, response, axes=-1)


def tap(rng: Rng, milliseconds: float, roughness: float = 0.4) -> np.ndarray:
    """敲一下的力：半个正弦加一点毛刺。越短越脆。"""
    n = max(4, int(milliseconds / 1000 * SR))
    pulse = np.sin(np.pi * np.arange(n) / n) ** 1.5
    return pulse * (1 + roughness * rng.standard_normal(n))


def strike(rng: Rng, modes: np.ndarray, t60: float, contact: float, bright: float = -3) -> np.ndarray:
    return through(tap(rng, contact), body(rng, modes, t60, t60 * 1.3 + 0.05, bright))


def thump(low: float, high: float, seconds: float, bend: float = 0.03) -> np.ndarray:
    """落地的分量：一个很快滑低的正弦。"""
    t = clock(seconds)
    f = low + (high - low) * np.exp(-t / bend)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * decay(seconds, seconds * 0.9, 0.002)


def slips(rng: Rng, seconds: float, rate: Curve, jitter: float = 0.35) -> np.ndarray:
    """粘住、滑开、又粘住：铁在铁上慢慢刮的力。rate 是每秒几次，几十次听成嘎吱，几次听成咔咔。"""
    speed = curve(rate, seconds)
    phase = np.cumsum(speed * (1 + jitter * wander(rng, seconds, 30, -1, 1))) / SR
    hits = np.flatnonzero(np.diff(np.floor(phase)) > 0)
    out = np.zeros(speed.size)
    out[hits] = rng.uniform(0.3, 1.0, hits.size)
    return through(out, tap(rng, 0.5))[: speed.size]


# ---- 水和肉 ----


def bubble(frequency: float, seconds: float, rise: float = 0.5) -> np.ndarray:
    """一颗气泡：频率往上滑，很快没了。"""
    t = clock(seconds)
    phase = 2 * np.pi * np.cumsum(frequency * (1 + rise * t / seconds)) / SR
    return np.sin(phase) * decay(seconds, seconds * 1.1, 0.0012)


def bubbles(
    rng: Rng, seconds: float, rate: float | Curve, low: float, high: float, stereo: bool = False, kinds: int = 28
) -> np.ndarray:
    """一片气泡。大的低而长，小的高而短。"""
    n = count(seconds)
    out = np.zeros((2, n) if stereo else n)
    share = [(t, r / kinds) for t, r in rate] if not isinstance(rate, (int, float)) else rate / kinds
    for frequency in np.exp(rng.uniform(np.log(low), np.log(high), kinds)):
        at = moments(rng, seconds, share)
        if at.size == 0:
            continue
        gains = sizes(rng, at.size, 7) * (low / frequency) ** 0.35
        grain = bubble(frequency, min(0.25, 11 / frequency + 0.004), rng.uniform(0.1, 0.9))
        out += scatter(seconds, at, pan(rng, gains) if stereo else gains, grain)
    return out


def squelch(rng: Rng, seconds: float, low: float = 180, high: float = 2600) -> np.ndarray:
    """湿肉：一阵被掐得一断一断的噪声，里面有气泡在挤。"""
    gate = np.abs(wander(rng, seconds, 55, -1, 1)) ** 1.6
    flesh = sweep(noise(rng, seconds, -2), [(0, high * 0.7), (seconds, low * 1.8)], 0.9) * gate
    wet = bubbles(rng, seconds, 90, low * 1.5, high)
    return mix((flesh, 0), (wet, -5)) * decay(seconds, seconds * 1.0, 0.004)


def splash(rng: Rng, seconds: float, size: float) -> np.ndarray:
    """蹚水、砸水。size 0–1，越大越低越长。"""
    top = 7500 - 4200 * size
    sheet = sweep(noise(rng, seconds, -1), [(0, top), (seconds * 0.5, top * 0.45), (seconds, top * 0.3)], 1.1)
    sheet *= env([(0, 0), (0.012 + 0.05 * size, 1), (seconds * 0.35, 0.22), (seconds, 0)], seconds)
    rate = [(0, 420), (seconds * 0.3, 160), (seconds, 12)]
    foam = bubbles(rng, seconds, rate, 900 - 650 * size, 5200 - 2600 * size)
    foam *= env([(0, 0.2), (0.05, 1), (seconds, 0.05)], seconds)
    plunge = thump(95 - 45 * size, 210, 0.18 + 0.35 * size)
    return mix((sheet, 0), (foam, -3), (plunge, -7 + 6 * size))


def sizzle(rng: Rng, seconds: float, density: float = 900) -> np.ndarray:
    """滋：水点在烫铁上炸开。高频噪声被许多小爆点切碎。"""
    hiss = band(noise(rng, seconds, 1), 3200, 14000) * wander(rng, seconds, 40, 0.3, 1)
    at = moments(rng, seconds, density)
    pops = scatter(seconds, at, sizes(rng, at.size, 9), band(noise(rng, 0.0016, 0), 2500, None))
    return mix((hiss, 0), (pops, 2))


def jet(rng: Rng, seconds: float, center: float, width: float = 0.8) -> np.ndarray:
    """漏汽、喷汽：气流的嘶，带一点抖和口上的哨音。"""
    flow = sweep(noise(rng, seconds, 0), [(0, center)], width) * wander(rng, seconds, 14, 0.75, 1)
    throat = sweep(noise(rng, seconds, 0), [(0, center * 0.42)], 0.12)
    return mix((flow, 0), (throat, -9))


# ---- 链子、风声、衣服 ----


def clinks(rng: Rng, seconds: float, rate: float | Curve, low: float = 1700, high: float = 4200, kinds: int = 9) -> np.ndarray:
    """链环互相磕。每一环的音都不一样。"""
    out = np.zeros(clock(seconds).size)
    share = rate / kinds if isinstance(rate, (int, float)) else [(t, r / kinds) for t, r in rate]
    for _ in range(kinds):
        ring = strike(rng, bar(rng, rng.uniform(low, high), 4), rng.uniform(0.05, 0.16), 0.18, -4)
        at = moments(rng, seconds, share)
        if at.size:
            out += scatter(seconds, at, sizes(rng, at.size, 6), ring)
    links = scatter(seconds, at := moments(rng, seconds, rate), sizes(rng, at.size, 6), tap(rng, 1.4))
    return mix((out, 0), (band(links, 300, 2400), -5))


def whoosh(rng: Rng, seconds: float, low: float, high: float, peak: float = 0.5) -> np.ndarray:
    """东西从空气里抡过去。"""
    path = [(0, low), (seconds * peak, high), (seconds, low * 1.2)]
    air = sweep(noise(rng, seconds, -1), path, 0.55) + 0.4 * sweep(noise(rng, seconds, -2), path, 1.2)
    return air * env([(0, 0), (seconds * peak * 0.6, 0.25), (seconds * peak, 1), (seconds * 0.8, 0.2), (seconds, 0)], seconds)


def leather(rng: Rng, seconds: float) -> np.ndarray:
    """衣服和皮带蹭一下。"""
    rub = band(noise(rng, seconds, -2), 350, 3800) * np.abs(wander(rng, seconds, 34, -1, 1))
    return rub * env([(0, 0), (seconds * 0.3, 1), (seconds, 0)], seconds)


# ---- 喉咙 ----


def growl(
    rng: Rng,
    seconds: float,
    pitch: Curve,
    formants: Sequence[tuple[float | Curve, float, float]],
    rough: float = 0.5,
    breath: float = 0.35,
    wet: float = 0.0,
) -> np.ndarray:
    """
    活东西的声。喉咙一下一下拍，每一下轻重不一；formants 是 (频率, 半宽几个八度, 分贝)。
    rough 是拍得多乱，breath 是漏气，wet 是喉咙里有水。
    """
    f0 = curve(pitch, seconds) * (1 + 0.05 * rough * wander(rng, seconds, 22, -1, 1))
    phase = np.cumsum(f0) / SR
    beat = np.floor(phase).astype(int)
    loud = rng.uniform(1 - 0.75 * rough, 1, beat[-1] + 2)
    loud[1::2] *= 1 - 0.45 * rough
    pulse = np.exp(-(phase - beat) * 7) * loud[beat]
    pulse -= signal.sosfiltfilt(signal.butter(1, 18, "lowpass", fs=SR, output="sos"), pulse)
    air = noise(rng, seconds, -2) * (0.35 + pulse / (np.max(pulse) + 1e-9))
    source = mix((pulse, 0), (air, 20 * np.log10(breath + 1e-4)))

    def gain(f: np.ndarray, t: np.ndarray) -> np.ndarray:
        total = np.full((f.size, t.size), db(-34))
        for center, width, level in formants:
            c = center if isinstance(center, (int, float)) else np.interp(t, *zip(*center))
            total += db(level) * np.exp(-0.5 * (np.log2(np.maximum(f, 8) / c) / width) ** 2)
        return total

    voice = saturate(shape_spectrum(source, gain), 1.6)
    if wet == 0:
        return voice
    gurgle = bubbles(rng, seconds, 45, 120, 900)
    flutter = 1 - 0.6 * wet * np.abs(wander(rng, seconds, 18, -1, 1))
    return mix((voice * flutter, 0), (gurgle, 20 * np.log10(wet) - 5))


# ---- 空间 ----


def room(rng: Rng, seconds: float, low_t60: float, high_t60: float, stereo: bool = False) -> np.ndarray:
    """混响的脉冲响应：越高的频率散得越快。"""
    channels = 2 if stereo else 1
    out = np.zeros((channels, count(seconds)))
    edges = [30, 120, 300, 700, 1600, 3600, 8000, 16000]
    for i, (low, high) in enumerate(zip(edges[:-1], edges[1:])):
        t60 = low_t60 + (high_t60 - low_t60) * i / (len(edges) - 2)
        part = np.atleast_2d(noise(rng, seconds, 0, channels))
        out += band(part, low, high) * decay(seconds, t60, 0.004) * (high - low) ** -0.12
    return out if stereo else out[0]


def reverb(x: np.ndarray, response: np.ndarray, wet_db: float) -> np.ndarray:
    tail = through(x, response)
    return mix((x, 0), (tail, wet_db))


# ---- 收尾 ----


def loop(make: Callable[[float], np.ndarray], seconds: float, fade: float = 1.0) -> np.ndarray:
    """做长一点，把多出来的尾巴叠进开头，首尾就接得上。"""
    x = make(seconds + fade)
    n, k = count(seconds), count(fade)
    ramp = np.sin(np.linspace(0, np.pi / 2, k))
    out = x[..., :n].copy()
    out[..., :k] = out[..., :k] * ramp + x[..., n : n + k] * ramp[::-1]
    return out


def edges(x: np.ndarray, fade_in: float = 0.001, fade_out: float = 0.02) -> np.ndarray:
    """两头收到 0，不留咔嗒声；尾巴上听不见的切掉。"""
    level = np.max(np.abs(np.atleast_2d(x)), axis=0)
    loudest = np.max(level)
    last = np.flatnonzero(level > loudest * db(-58))[-1]
    x = x[..., : min(x.shape[-1], last + count(fade_out))].copy()
    a, b = count(fade_in), min(count(fade_out), x.shape[-1])
    x[..., :a] *= np.linspace(0, 1, a)
    x[..., -b:] *= np.linspace(1, 0, b) ** 2
    return x
