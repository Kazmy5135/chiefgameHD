"""红玻璃油灯：栈道、腌肉棚、广场用。形体和装配见 _lamp.py。"""
from . import _lamp
from ._lamp import VIEW, measure  # noqa: F401
from ._scald_scene import shot



def compare(k, mode=0):
    return shot(k, "oil_lamp_red", {"前景": (2300, 330, 2720, 720), "栈道": (1480, 640, 1700, 820)}, mode=mode)

def make():
    return _lamp.make("oil_lamp_red", 8)
