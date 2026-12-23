"""登记表：每个声音一个函数。种子由名字和第几个变化算出，加一个声音不会改到别的。"""

from __future__ import annotations

import zlib
from dataclasses import dataclass
from typing import Callable

import numpy as np

from .core import edges, loop


@dataclass(frozen=True)
class Sound:
    name: str
    bank: str
    variants: int
    is_loop: bool
    make: Callable[[np.random.Generator, int], np.ndarray]
    # 写在哪个模块的哪个函数里，改了才重做
    module: str
    function: str

    def render(self, variant: int) -> np.ndarray:
        rng = np.random.default_rng(zlib.crc32(f"{self.name}/{variant}".encode()))
        return self.make(rng, variant)


SOUNDS: dict[str, Sound] = {}


def _add(sound: Sound) -> None:
    if sound.name in SOUNDS:
        raise ValueError(f"声音重名：{sound.name}")
    SOUNDS[sound.name] = sound


def _home(make: Callable) -> tuple[str, str]:
    return make.__module__.rsplit(".", 1)[-1], make.__name__


def shot(bank: str, name: str, variants: int, fade_in: float = 0.001):
    """一次性的。函数收 (rng, 第几个变化)。"""

    def register(make):
        _add(Sound(name, bank, variants, False, lambda rng, i: edges(make(rng, i), fade_in), *_home(make)))
        return make

    return register


def looped(bank: str, name: str, seconds: float, fade: float = 1.0):
    """循环的。函数收 (rng, 秒数)，首尾由 loop 接好。"""

    def register(make):
        _add(Sound(name, bank, 1, True, lambda rng, _: loop(lambda s: make(rng, s), seconds, fade), *_home(make)))
        return make

    return register


def looped_exact(bank: str, name: str):
    """自己已经首尾相接的循环，如按小节写的音乐。"""

    def register(make):
        _add(Sound(name, bank, 1, True, lambda rng, _: make(rng), *_home(make)))
        return make

    return register
