"""做循环动作用的小工具：缓动，和「跑到稳态再取一圈」的弹簧。"""
import numpy as np


def smooth(x):
    x = np.clip(x, 0, 1)
    return x * x * x * (x * (x * 6 - 15) + 10)


def spring_loop(target, dt, freq, damp, impulse=None, floor=None, loops=6):
    """二阶弹簧追 target（一圈的采样，首尾相接）。impulse 是逐帧的速度冲量；floor 是硬限位，碰到会弹回三成。返回稳态的一圈。"""
    w = 2 * np.pi * freq; x = float(np.mean(target)); v = 0.0; n = len(target); out = np.zeros(n); sub = 4; h = dt / sub
    for _ in range(loops):
        for i in range(n):
            if impulse is not None:
                v += impulse[i]
            for k in range(sub):
                g = target[i] + (target[(i + 1) % n] - target[i]) * k / sub
                v += (w * w * (g - x) - 2 * damp * w * v) * h; x += v * h
                if floor is not None and x < floor:
                    x = floor; v = -v * 0.3
            out[i] = x
    return out


class Loop:
    """把一圈采样包成可按时间取值的周期函数。"""

    def __init__(self, arr, dur):
        self.a = np.asarray(arr, float); self.d = dur

    def __call__(self, t):
        n = len(self.a); u = (t / self.d % 1.0) * n; i = int(u) % n; f = u - int(u)
        return self.a[i] * (1 - f) + self.a[(i + 1) % n] * f
