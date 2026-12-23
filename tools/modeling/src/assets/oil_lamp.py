"""琥珀油灯：穹顶、铁釜、桥边用。形体和装配见 _lamp.py。"""
from . import _lamp
from ._lamp import VIEW, measure  # noqa: F401


def make():
    return _lamp.make("oil_lamp", 3)
