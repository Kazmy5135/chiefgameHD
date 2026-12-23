"""立式锅炉外面的管子，a 式。装配见 _boiler_pipes.py。"""
from . import _boiler_pipes
from ._boiler_pipes import VIEW, measure  # noqa: F401


def make():
    return _boiler_pipes.make("boiler_pipes_a")
