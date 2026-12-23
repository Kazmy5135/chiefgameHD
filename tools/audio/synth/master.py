"""出厂前的统一处理：去直流和次声，按响度调平，压住峰值。运行时的音量配置都以这里的响度为准。"""

from __future__ import annotations

import numpy as np
from scipy import fft, signal
from scipy.ndimage import maximum_filter1d, uniform_filter1d

from .core import SR, db

# 一次性的按最响的那一小段算，循环的按整段算，单位 LUFS
TARGET = -20.0
WINDOW = 0.1
CEILING = db(-1.5)
# 又短又尖的声音响度够不上，最多让限幅器压掉这么多分贝，再多就糊了
MAX_SQUASH = 5.0


def finish(x: np.ndarray, is_loop: bool) -> np.ndarray:
    x = without_rumble(x, is_loop)
    gain = db(TARGET - loudness(x, is_loop))
    peak = np.max(np.abs(x))
    gain = min(gain, CEILING / peak * db(MAX_SQUASH))
    return limit(x * gain, is_loop)


def without_rumble(x: np.ndarray, is_loop: bool) -> np.ndarray:
    """20 Hz 以下喇叭放不出来，只占峰值。在频谱上切，不改相位；循环的正好首尾相接。"""
    n = x.shape[-1]
    size = n if is_loop else fft.next_fast_len(n + SR // 2, real=True)
    f = fft.rfftfreq(size, 1 / SR)
    keep = 1 / (1 + (24 / np.maximum(f, 1e-3)) ** 6)
    keep[0] = 0
    out = fft.irfft(fft.rfft(x, size) * keep, size)[..., :n]
    if is_loop:
        return out
    # 切完两头会翘起一点，重新收到 0
    a, b = min(48, n // 4), min(960, n // 4)
    out[..., :a] *= np.linspace(0, 1, a)
    out[..., -b:] *= np.linspace(1, 0, b)
    return out


def weighted(x: np.ndarray) -> np.ndarray:
    """ITU-R BS.1770 的 K 计权，48 kHz 的系数。"""
    shelf = signal.lfilter(
        [1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585], x
    )
    return signal.lfilter([1, -2, 1], [1, -1.99004745483398, 0.99007225036621], shelf)


def loudness(x: np.ndarray, is_loop: bool) -> float:
    power = np.sum(np.atleast_2d(weighted(x)) ** 2, axis=0)
    if is_loop:
        level = np.mean(power)
    else:
        window = int(WINDOW * SR)
        level = np.max(uniform_filter1d(np.pad(power, window), window))
    return -0.691 + 10 * np.log10(level + 1e-12)


def limit(x: np.ndarray, is_loop: bool) -> np.ndarray:
    """提前看几毫秒，平着往下压，不削波。"""
    look = int(0.004 * SR)
    mode = "wrap" if is_loop else "constant"
    level = np.max(np.abs(np.atleast_2d(x)), axis=0)
    need = np.minimum(1, CEILING / np.maximum(maximum_filter1d(level, 2 * look + 1, mode=mode), 1e-9))
    smooth = uniform_filter1d(need, look, mode="wrap" if is_loop else "nearest")
    return x * np.minimum(smooth, need)
