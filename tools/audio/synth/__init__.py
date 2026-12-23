"""全部声音的登记表。加一组就在 GROUPS 里加一个模块名。"""

from importlib import import_module

from .registry import SOUNDS

GROUPS = ("weather", "hunter", "creatures", "king", "music")


def load_all() -> None:
    for name in GROUPS:
        import_module(f"{__name__}.{name}")


__all__ = ["SOUNDS", "load_all"]
