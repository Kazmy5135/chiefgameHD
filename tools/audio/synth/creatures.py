"""
小怪和大怪的声音。每只先定一个「身子」，它所有的声音都从那里响出来，这样闭着眼也分得清：

沸蟹是一口扣着的铁锅，里头在开；挂檐灯是玻璃、细链子和一囊水；假铆钉是一颗小铁钉；过路管是一截空管子；
借檐的是一片片松了的铁皮；接雨的是半满的水箱；添煤的是炉膛和活塞；老汽包是一整只大锅炉。
只有接雨的、添煤的带一点喉咙，其余靠身子出声。
"""

from __future__ import annotations

import numpy as np

from .core import (
    Curve, Rng, SR, band, bar, body, bubbles, clinks, clock, decay, env, fit, growl, jet, mix, moments, noise, plate,
    scatter, sizes, sizzle, slips, splash, squelch, strike, sweep, tap, through, thump, wander, whoosh,
)
from .registry import looped, shot


def knocks(rng: Rng, seconds: float, times: np.ndarray, grain: np.ndarray, spread: float = 4) -> np.ndarray:
    return scatter(seconds, times, sizes(rng, times.size, spread), grain)


def groan(rng: Rng, response: np.ndarray, seconds: float, rate: Curve, shape: Curve, jitter: float = 0.35) -> np.ndarray:
    """身子吃住劲，慢慢拧：嘎——。"""
    return fit(through(slips(rng, seconds, rate, jitter), response), seconds) * env(shape, seconds)


def slosh(rng: Rng, seconds: float, low: float = 90, high: float = 700) -> np.ndarray:
    """肚子里的水晃一下。"""
    swell = env([(0, 0), (seconds * 0.4, 1), (seconds, 0)], seconds)
    push = sweep(noise(rng, seconds, -3), [(0, low * 1.5), (seconds * 0.5, high), (seconds, low * 2)], 0.8)
    return mix((push * swell, -3), (bubbles(rng, seconds, 60, low, high * 2) * swell, 0))


# ---- 伞背沸蟹：一口扣着的铁锅 ----


def pot(rng: Rng) -> np.ndarray:
    return body(rng, plate(rng, 92 * rng.uniform(0.96, 1.04), 60, 1.25, 7000), 0.6, 0.8, -1.8, 0.45)


def claw(rng: Rng) -> np.ndarray:
    return through(tap(rng, 0.5), body(rng, plate(rng, rng.uniform(480, 620), 26, 2.4, 9000), 0.06, 0.1, -1))


@shot("creatures", "crab_step", 6)
def crab_step(rng: Rng, i: int) -> np.ndarray:
    """尖脚扎进板子或泥里：笃，带一点水。"""
    return mix((claw(rng), 0), (thump(85, 170, 0.09), -4), (splash(rng, 0.25, 0.2), -9, 0.01))


@shot("creatures", "crab_alert", 2)
def crab_alert(rng: Rng, i: int) -> np.ndarray:
    """六条排汽缝从左到右依次喷一口，双钳咔咔张开。"""
    puffs = [(jet(rng, 0.13, 2600 + 260 * k, 0.8) * decay(0.13, 0.14, 0.008), -4.0, 0.25 + 0.085 * k) for k in range(6)]
    return mix(*puffs, (claw(rng), 0, 0.28), (claw(rng), -2, 0.4), (thump(60, 110, 0.2), -5, 0.25))


@shot("creatures", "crab_windup", 3)
def crab_windup(rng: Rng, i: int) -> np.ndarray:
    """要冲了：腿抠住木板，锅身往后压，里头的水越滚越急。"""
    seconds = 0.85
    lean = groan(rng, pot(rng), seconds, [(0, 26), (seconds, 74)], [(0, 0.15), (0.7, 1), (seconds, 0.3)])
    boil = bubbles(rng, seconds, [(0, 30), (seconds, 260)], 160, 1100) * env([(0, 0.2), (seconds, 1)], seconds)
    grip = knocks(rng, seconds, np.array([0.03, 0.16, 0.24]), claw(rng))
    return mix((lean, 0), (boil, -4), (grip, -5))


@shot("creatures", "crab_charge", 2)
def crab_charge(rng: Rng, i: int) -> np.ndarray:
    """横着冲过来：六条腿一阵乱蹬，铁锅哐哐响。"""
    seconds = 1.25
    legs = np.sort(np.cumsum(rng.uniform(0.045, 0.085, 17)))
    run = knocks(rng, seconds, legs, claw(rng))
    ground = knocks(rng, seconds, legs[::2], thump(64, 120, 0.12))
    lid = fit(through(knocks(rng, seconds, legs[::3], tap(rng, 1.5)), pot(rng)), seconds)
    shape = env([(0, 0.4), (0.3, 1), (1.0, 0.8), (seconds, 0)], seconds)
    scrape = band(noise(rng, 0.4, -2), 300, 3000) * decay(0.4, 0.4, 0.05)
    return mix((run * shape, 0), (ground * shape, -1), (lid * shape, -3), (scrape, -9, 0.95))


@shot("creatures", "crab_slam", 4)
def crab_slam(rng: Rng, i: int) -> np.ndarray:
    """大钳砸下来，卡进木板。"""
    wood = body(rng, plate(rng, 84, 34, 2.8, 4200), 0.24, 0.36, -2.5, 0.35)
    return mix((through(tap(rng, 1.6), wood), 0), (thump(42, 160, 0.36), 0), (claw(rng), -2), (claw(rng), -8, 0.05))


@shot("creatures", "crab_snap", 3)
def crab_snap(rng: Rng, i: int) -> np.ndarray:
    """钳子合上：咔！"""
    return mix((whoosh(rng, 0.2, 300, 1300, 0.8), -9), (claw(rng), 0, 0.17), (claw(rng), -3, 0.185), (thump(80, 240, 0.12), -2, 0.17))


@shot("creatures", "crab_hurt", 4)
def crab_hurt(rng: Rng, i: int) -> np.ndarray:
    """挨打：锅里的汽从缝里挤出来，呲，壳跟着抖。"""
    seconds = rng.uniform(0.35, 0.5)
    squeeze = jet(rng, seconds, rng.uniform(1700, 2300), 0.5) * decay(seconds, seconds, 0.015)
    shake = fit(through(slips(rng, seconds, [(0, 60), (seconds, 22)]), pot(rng)), seconds) * decay(seconds, seconds)
    return mix((squeeze, 0), (shake, -3), (squelch(rng, 0.2, 200, 1600), -6))


@shot("creatures", "crab_shut", 3)
def crab_shut(rng: Rng, i: int) -> np.ndarray:
    """壳扣到底：一声闷响，里面憋住了。"""
    lid = through(tap(rng, 2.6), pot(rng))
    return mix((lid, 0), (thump(44, 110, 0.32), 0), (jet(rng, 0.25, 1500) * decay(0.25, 0.25), -13, 0.02))


@shot("creatures", "crab_vent", 2, fade_in=0.05)
def crab_vent(rng: Rng, i: int) -> np.ndarray:
    """掀壳透气：铁盖慢慢撬起来，白汽滚出来，底下咕嘟咕嘟，喘三口。"""
    seconds = 2.7
    lift = groan(rng, pot(rng), 1.3, [(0, 16), (0.6, 44), (1.3, 20)], [(0, 0.3), (0.6, 1), (1.3, 0)])
    steam = band(noise(rng, seconds, -1.5), 500, 9000)
    breaths = sum(np.exp(-(((clock(seconds) - at) / 0.26) ** 2)) * size for at, size in ((0.8, 1), (1.5, 0.7), (2.15, 0.45)))
    boil = bubbles(rng, seconds, 120, 120, 800) * env([(0, 0), (0.5, 1), (2.3, 0.7), (seconds, 0)], seconds)
    return mix((lift, -4), (steam * breaths, 0), (boil, -3))


@shot("creatures", "crab_flip", 2)
def crab_flip(rng: Rng, i: int) -> np.ndarray:
    """翻过去：壳砸地，像锅盖一样转着晃，越晃越快。"""
    gaps = 0.34 * 0.82 ** np.arange(9)
    wobble = np.concatenate([[0.0], np.cumsum(gaps)])
    rim = through(tap(rng, 1.8), pot(rng))
    layers = [(rim, float(-1.8 * k), float(at)) for k, at in enumerate(wobble)]
    return mix(*layers, (thump(40, 130, 0.4), 1), (splash(rng, 0.4, 0.5), -10))


@shot("creatures", "crab_death", 2)
def crab_death(rng: Rng, i: int) -> np.ndarray:
    """腿一条条蜷起来，长长一口汽泄完，壳扣下来，腿尖最后还敲两下。"""
    seconds = 2.1
    last = jet(rng, seconds, 1500, 0.9) * env([(0, 0), (0.1, 1), (0.9, 0.6), (seconds, 0)], seconds)
    legs = knocks(rng, seconds, np.sort(rng.uniform(0.1, 1.8, 7)), claw(rng))
    sag = groan(rng, pot(rng), seconds, [(0, 40), (seconds, 7)], [(0, 0.6), (seconds, 0.1)])
    return mix((last, -2), (legs, -5), (sag, -3), (crab_shut(rng, i), 1, 2.05), (claw(rng), -9, 2.75), (claw(rng), -12, 2.98))


# ---- 挂檐灯：玻璃、细链子、一囊水 ----


def glass(rng: Rng) -> np.ndarray:
    return strike(rng, bar(rng, rng.uniform(1150, 1600), 5), 0.35, 0.3, -3)


@shot("creatures", "lamp_alert", 2)
def lamp_alert(rng: Rng, i: int) -> np.ndarray:
    """灯不摆了。链子最后响一节，囊里那只眼湿漉漉地张开。"""
    lid = squelch(rng, 0.3, 380, 2600) * env([(0, 0), (0.15, 1), (0.3, 0)], 0.3)
    return mix((clinks(rng, 0.12, 40, 2300, 4600), -4), (glass(rng), -6, 0.1), (lid, 0, 0.35), (slosh(rng, 0.4, 160), -7, 0.3))


@shot("creatures", "lamp_fill", 2, fade_in=0.05)
def lamp_fill(rng: Rng, i: int) -> np.ndarray:
    """要倒水了：链子一节节往上收，囊越鼓越满，水的音越来越高。"""
    seconds = 1.55
    ratchet = knocks(rng, seconds, np.arange(0.1, 1.3, 0.13), strike(rng, bar(rng, 1900, 4), 0.09, 0.2), 2)
    fill = bubbles(rng, seconds, [(0, 60), (seconds, 330)], 240, 1500)
    strain = sweep(noise(rng, seconds, -1), [(0, 320), (seconds, 1250)], 0.16)
    rise = env([(0, 0.12), (1.35, 1), (seconds, 0.6)], seconds)
    return mix((fill * rise, 0), (strain * rise, -5), (ratchet, -6))


@shot("creatures", "lamp_pour", 3)
def lamp_pour(rng: Rng, i: int) -> np.ndarray:
    """底下四瓣一翻，一桶沸水扣下来，满地滋滋响。"""
    dump = splash(rng, 1.0, 0.6)
    burn = sizzle(rng, 1.5, 1300) * env([(0, 0), (0.12, 1), (1.5, 0)], 1.5)
    return mix((claw(rng), -8), (dump, 0, 0.1), (burn, -5, 0.2), (clinks(rng, 0.3, 40, 2300, 4600), -12, 0.05))


@shot("creatures", "lamp_whip", 3)
def lamp_whip(rng: Rng, i: int) -> np.ndarray:
    """细链子甩直：嗖——铮。"""
    run = clinks(rng, 0.4, [(0, 40), (0.3, 170), (0.4, 40)], 2300, 4800)
    return mix((whoosh(rng, 0.36, 420, 2100, 0.7), 0), (run, -5), (glass(rng), -6, 0.28))


@shot("creatures", "lamp_leap", 2)
def lamp_leap(rng: Rng, i: int) -> np.ndarray:
    """八条肋一起弹开，湿的一兜罩过来。"""
    ribs = knocks(rng, 0.25, np.sort(rng.uniform(0, 0.09, 8)), claw(rng))
    return mix((ribs, 0), (whoosh(rng, 0.42, 200, 900, 0.5), -2), (squelch(rng, 0.3, 200, 2200), -3, 0.25))


@shot("creatures", "lamp_hurt", 4)
def lamp_hurt(rng: Rng, i: int) -> np.ndarray:
    """整条链子抖起来，玻璃磕响，囊里的水一荡。"""
    return mix((clinks(rng, 0.45, [(0, 130), (0.45, 20)], 2300, 4800), 0), (glass(rng), -3), (slosh(rng, 0.45, 160, 900), 0, 0.02))


@shot("creatures", "lamp_fall", 2)
def lamp_fall(rng: Rng, i: int) -> np.ndarray:
    """灯罩先着地，囊摔扁再弹回来。"""
    hood = strike(rng, plate(rng, 260, 50, 1.8, 9000), 0.5, 0.7, -1)
    return mix((hood, 0), (thump(60, 170, 0.22), -1), (squelch(rng, 0.4, 150, 1800), -1, 0.02), (glass(rng), -6, 0.04), (hood, -13, 0.26))


@shot("creatures", "lamp_death", 2)
def lamp_death(rng: Rng, i: int) -> np.ndarray:
    """囊破一个口，水往外淌，肋条一条条合拢。"""
    seconds = 1.9
    run = bubbles(rng, seconds, [(0, 420), (seconds, 25)], 300, 2200) * env([(0, 1), (1.2, 0.5), (seconds, 0)], seconds)
    ribs = knocks(rng, seconds, np.linspace(0.5, 1.7, 8) + rng.uniform(-0.05, 0.05, 8), claw(rng))
    return mix((squelch(rng, 0.35, 160, 2800), 0), (run, -3), (ribs, -9), (glass(rng), -10, 1.75))


# ---- 假铆钉：一颗小铁钉 ----


def nail(rng: Rng) -> np.ndarray:
    return strike(rng, bar(rng, rng.uniform(1500, 2100), 5), rng.uniform(0.07, 0.14), 0.25, -1)


@shot("creatures", "rivet_step", 6)
def rivet_step(rng: Rng, i: int) -> np.ndarray:
    return mix((nail(rng), 0), (tap(rng, 0.8), -7))


@shot("creatures", "rivet_popout", 4)
def rivet_popout(rng: Rng, i: int) -> np.ndarray:
    """转半圈，咔，从墙里拔出来，带一撮锈。"""
    wall = body(rng, plate(rng, 340, 34, highest=8000), 0.18, 0.25, -1.5)
    turn = fit(through(slips(rng, 0.22, [(0, 90), (0.22, 260)]), wall), 0.22)
    rust = knocks(rng, 0.25, moments(rng, 0.25, 90), tap(rng, 0.4))
    return mix((turn, -5), (through(tap(rng, 0.7), wall), 0, 0.22), (nail(rng), -4, 0.23), (rust, -12, 0.24))


@shot("creatures", "rivet_windup", 3)
def rivet_windup(rng: Rng, i: int) -> np.ndarray:
    """四条腿压平，钉杆在底下越转越快。"""
    seconds = 0.45
    spin = fit(through(slips(rng, seconds, [(0, 35), (seconds, 190)], 0.1), nail(rng)), seconds)
    return spin * env([(0, 0.1), (seconds, 1)], seconds)


@shot("creatures", "rivet_leap", 4)
def rivet_leap(rng: Rng, i: int) -> np.ndarray:
    return mix((nail(rng), 0), (whoosh(rng, 0.24, 900, 2800, 0.5), -3))


@shot("creatures", "rivet_stick", 4)
def rivet_stick(rng: Rng, i: int) -> np.ndarray:
    """扎进木板：笃。"""
    wood = body(rng, plate(rng, 210, 24, 2.8, 4500), 0.09, 0.14, -2)
    return mix((through(tap(rng, 0.6), wood), 0), (nail(rng), -8), (thump(110, 240, 0.07), -4))


@shot("creatures", "rivet_death", 4)
def rivet_death(rng: Rng, i: int) -> np.ndarray:
    """帽子被打飞，在地上像硬币一样转，越转越快，停。"""
    gaps = 0.15 * 0.83 ** np.arange(14)
    ring = nail(rng)
    layers = [(ring, float(-1.1 * k), float(at)) for k, at in enumerate(0.16 + np.cumsum(gaps))]
    return mix((nail(rng), 0), (squelch(rng, 0.12, 700, 4500), -3), *[(x, gain - 6, at) for x, gain, at in layers])


@looped("creatures", "rivet_gnaw", 5.2, 0.4)
def rivet_gnaw(rng: Rng, seconds: float) -> np.ndarray:
    """啃棚：钉杆在铁皮上钻，咯咯咯，隔一会儿停一下换口气。"""
    sheet = body(rng, plate(rng, 430, 46, 2.2, 8500), 0.12, 0.2, -1)
    drill = fit(through(slips(rng, seconds, [(0, 27), (seconds, 27)], 0.6), sheet), seconds)
    return drill * (0.12 + 0.88 * (np.sin(2 * np.pi * clock(seconds) / 2.05) > -0.7))


# ---- 过路管：一截空管子 ----


def pipe(rng: Rng, lowest: float = 108) -> np.ndarray:
    """管子里的气柱成倍数，管壁不成倍数；合在一起才像空管子。"""
    air = lowest * np.arange(1, 15) * rng.uniform(0.995, 1.005, 14)
    wall = plate(rng, 620, 24, 3, 7500)
    return mix((body(rng, air, 0.4, 0.55, -4), 0), (body(rng, wall, 0.2, 0.3, -1.5), -4))


@shot("creatures", "pipe_step", 5)
def pipe_step(rng: Rng, i: int) -> np.ndarray:
    """一对对小腿跟着敲过去，像手指敲桌子。"""
    grain = strike(rng, bar(rng, 980, 4), 0.05, 0.5, -3)
    return knocks(rng, 0.2, np.array([0.0, 0.035, 0.07, 0.11]), grain)


@shot("creatures", "pipe_alert", 2, fade_in=0.02)
def pipe_alert(rng: Rng, i: int) -> np.ndarray:
    """立起来闻：气从管子里一吸一吸。"""
    seconds = 0.9
    sniffs = sum(np.exp(-(((clock(seconds) - at) / 0.07) ** 2)) for at in (0.14, 0.38, 0.6))
    air = fit(through(noise(rng, seconds, -1) * sniffs, pipe(rng, 96)), seconds)
    return mix((air, 0), (squelch(rng, 0.3, 300, 2400), -7, 0.6))


@shot("creatures", "pipe_windup", 2)
def pipe_windup(rng: Rng, i: int) -> np.ndarray:
    """汽从管子深处一节节顶上来：咚咚咚咚，一声比一声近、比一声高。"""
    seconds = 1.1
    layers = []
    for k in range(12):
        layers.append((through(tap(rng, 1.6), pipe(rng, 74 + 7 * k)), -15.0 + 1.3 * k, 0.05 + 0.083 * k))
    hiss = sweep(noise(rng, seconds, 0), [(0, 500), (seconds, 2600)], 0.5) * env([(0, 0.02), (seconds, 1)], seconds)
    return fit(mix(*layers, (hiss, -8)), seconds + 0.1)


@shot("creatures", "pipe_blast", 2)
def pipe_blast(rng: Rng, i: int) -> np.ndarray:
    """六瓣一下全开，白汽喷出来，整根管子跟着吼。"""
    seconds = 1.95
    shape = env([(0, 0), (0.04, 1), (1.5, 0.75), (seconds, 0)], seconds)
    roar = fit(through(noise(rng, seconds, -2) * wander(rng, seconds, 30, 0.5, 1), pipe(rng, 82)), seconds)
    return mix((jet(rng, seconds, 2600, 1.2) * shape, 0), (roar * shape, 0), (thump(55, 180, 0.3), -2))


@shot("creatures", "pipe_snap", 3)
def pipe_snap(rng: Rng, i: int) -> np.ndarray:
    """前嘴假咬，后嘴翻过来真咬：嗒，哐！"""
    bite = through(tap(rng, 0.6), pipe(rng, 150))
    return mix((bite, -9, 0.1), (whoosh(rng, 0.24, 350, 1300, 0.7), -7, 0.4), (bite, 0, 0.6), (thump(75, 200, 0.14), -2, 0.6), (squelch(rng, 0.14, 300, 2400), -6, 0.61))


@shot("creatures", "pipe_coil", 3)
def pipe_coil(rng: Rng, i: int) -> np.ndarray:
    """一圈圈缠紧：法兰咔咔错过去，肉圈挤得吱吱响。"""
    seconds = 0.9
    joints = knocks(rng, seconds, np.cumsum(np.full(9, 0.09)), through(tap(rng, 0.8), pipe(rng, 140)))
    return mix((joints, 0), (squelch(rng, seconds, 160, 1500), -3), (groan(rng, pipe(rng, 120), seconds, [(0, 40), (seconds, 90)], [(0, 0.2), (seconds, 1)]), -4))


@shot("creatures", "pipe_clunk", 3)
def pipe_clunk(rng: Rng, i: int) -> np.ndarray:
    """最后一节在管口卡一下：咚。"""
    return mix((through(tap(rng, 2), pipe(rng, 70)), 0), (thump(58, 120, 0.2), -2), (squelch(rng, 0.2, 200, 1500), -9))


@shot("creatures", "pipe_hurt", 4)
def pipe_hurt(rng: Rng, i: int) -> np.ndarray:
    """空管子挨一下：当——，尾巴上抽一口气。"""
    gasp = through(noise(rng, 0.25, -1) * env([(0, 0), (0.18, 1), (0.25, 0)], 0.25), pipe(rng, 190))
    return mix((through(tap(rng, 0.7), pipe(rng, rng.uniform(120, 160))), 0), (gasp, -4, 0.06))


@shot("creatures", "pipe_death", 2)
def pipe_death(rng: Rng, i: int) -> np.ndarray:
    """从中间断开，锈水淌出来，两头的嘴先后松掉。"""
    tear = groan(rng, pipe(rng, 90), 0.5, [(0, 120), (0.5, 30)], [(0, 1), (0.5, 0)])
    water = bubbles(rng, 1.7, [(0, 260), (1.7, 10)], 180, 1400) * env([(0, 0.3), (0.2, 1), (1.7, 0)], 1.7)
    return mix(
        (through(tap(rng, 0.8), pipe(rng, 100)), 0), (tear, -1), (squelch(rng, 0.4, 150, 1900), -3, 0.05),
        (water, -4, 0.3), (pipe_clunk(rng, 0), -5, 1.4), (pipe_clunk(rng, 1), -8, 2.0),
    )


# ---- 借檐的：一片片松了的铁皮 ----


def tin(rng: Rng) -> np.ndarray:
    return body(rng, plate(rng, rng.uniform(150, 210), 60, 2.6, 8500), 0.28, 0.4, -0.5, 0.35)


def rattle(rng: Rng, seconds: float, rate: Curve, shape: Curve) -> np.ndarray:
    """几片铁皮挨个哗啦。"""
    out = np.zeros(clock(seconds).size)
    for _ in range(5):
        at = moments(rng, seconds, [(t, r / 5) for t, r in rate])
        if at.size:
            out += knocks(rng, seconds, at, through(tap(rng, 0.7), tin(rng)), 6)
    return out * env(shape, seconds)


@shot("creatures", "roof_step", 4)
def roof_step(rng: Rng, i: int) -> np.ndarray:
    """靴子落地，铁皮从那个角开始哗啦响一遍。"""
    boot = mix((thump(48, 120, 0.26), 0), (strike(rng, plate(rng, 120, 26, 2.8, 3500), 0.14, 2, -3), -1))
    return mix((boot, 0), (rattle(rng, 0.5, [(0, 70), (0.5, 12)], [(0, 1), (0.5, 0)]), -8, 0.03))


@shot("creatures", "roof_creak", 3, fade_in=0.03)
def roof_creak(rng: Rng, i: int) -> np.ndarray:
    """节疤掀开一条缝：老木头吱——。"""
    beam = body(rng, plate(rng, 190, 26, 3, 3600), 0.12, 0.2, -2)
    return groan(rng, beam, 0.9, [(0, 22), (0.5, 62), (0.9, 30)], [(0, 0.1), (0.5, 1), (0.9, 0)])


@shot("creatures", "roof_curtain", 2)
def roof_curtain(rng: Rng, i: int) -> np.ndarray:
    """前后沿的牙像帘子一样哗地放下来。"""
    teeth = knocks(rng, 0.6, np.sort(rng.uniform(0, 0.38, 34)), claw(rng))
    return mix((teeth, 0), (rattle(rng, 0.7, [(0, 90), (0.7, 20)], [(0, 1), (0.7, 0)]), -4), (thump(50, 130, 0.3), -1, 0.4))


@shot("creatures", "roof_windup", 2)
def roof_windup(rng: Rng, i: int) -> np.ndarray:
    """往下蹲：梁吱嘎弯下去，铁皮打颤，口水先滴下来。"""
    seconds = 1.4
    beam = body(rng, plate(rng, 105, 34, 2.8, 3800), 0.2, 0.32, -2)
    bend = groan(rng, beam, seconds, [(0, 14), (seconds, 58)], [(0, 0.2), (1.2, 1), (seconds, 0.4)])
    drool = bubbles(rng, seconds, 26, 260, 1500)
    return mix((bend, 0), (rattle(rng, seconds, [(0, 10), (seconds, 110)], [(0, 0.2), (seconds, 1)]), -5), (drool, -7))


@shot("creatures", "roof_slam", 3)
def roof_slam(rng: Rng, i: int) -> np.ndarray:
    """整间棚子拍下来：木头、铁皮、地面一起响。"""
    beam = body(rng, plate(rng, 78, 44, 2.6, 4200), 0.3, 0.45, -2.5)
    return mix((through(tap(rng, 2), beam), 0), (thump(38, 140, 0.45), 1), (rattle(rng, 0.8, [(0, 190), (0.8, 10)], [(0, 1), (0.8, 0)]), -3))


@shot("creatures", "roof_hurt", 4)
def roof_hurt(rng: Rng, i: int) -> np.ndarray:
    """铁皮像鸡毛一样从挨打处依次炸起来，再一片片放平。"""
    return mix((rattle(rng, 0.6, [(0, 160), (0.2, 90), (0.6, 14)], [(0, 1), (0.6, 0)]), 0), (roof_creak(rng, i), -5, 0.05))


@shot("creatures", "roof_death", 2)
def roof_death(rng: Rng, i: int) -> np.ndarray:
    """四条腿慢慢滑开，棚顶往下沉，离地半米铁皮全松了，哗啦一地。价目牌最后落。"""
    beam = body(rng, plate(rng, 82, 40, 2.7, 3800), 0.3, 0.45, -2)
    sink = groan(rng, beam, 2.7, [(0, 40), (2.7, 9)], [(0, 0.3), (1.2, 1), (2.7, 0.5)])
    heap = rattle(rng, 1.4, [(0, 210), (0.5, 90), (1.4, 5)], [(0, 1), (1.4, 0)])
    return mix((sink, -5), (roof_slam(rng, i), 0, 2.85), (heap, -2, 2.88), (through(tap(rng, 1), tin(rng)), -9, 4.3))


# ---- 接雨的：半满的水箱 ----


def tank(rng: Rng) -> np.ndarray:
    return body(rng, plate(rng, rng.uniform(62, 74), 50, 1.3, 3600), 0.75, 1.0, -2.5, 0.45)


@shot("creatures", "funnel_step", 4)
def funnel_step(rng: Rng, i: int) -> np.ndarray:
    """煮白的大脚掌啪地落下，肚子里的水跟着晃。"""
    sole = band(noise(rng, 0.04, -1), 300, 3500) * decay(0.04, 0.04)
    return mix((sole, -3), (thump(52, 120, 0.2), 0), (slosh(rng, 0.5, 80, 500), -3, 0.08))


@shot("creatures", "funnel_alert", 2)
def funnel_alert(rng: Rng, i: int) -> np.ndarray:
    """漏斗抬起来对着人，里面咕噜一声。"""
    throat = through(bubbles(rng, 0.7, [(0, 20), (0.4, 60), (0.7, 5)], 80, 360), tank(rng))
    return mix((groan(rng, tank(rng), 0.7, [(0, 12), (0.7, 30)], [(0, 0.3), (0.5, 1), (0.7, 0)]), -4), (throat, 0, 0.6))


@shot("creatures", "funnel_windup", 2)
def funnel_windup(rng: Rng, i: int) -> np.ndarray:
    """肚子一压，水顺着鹅颈管往上涌，越涌越高。"""
    seconds = 1.2
    rise = bubbles(rng, seconds, [(0, 40), (seconds, 300)], 110, 700)
    pipe_air = sweep(noise(rng, seconds, -1), [(0, 160), (seconds, 900)], 0.25)
    shape = env([(0, 0.15), (seconds, 1)], seconds)
    return mix((through(rise * shape, tank(rng)), 0), (rise * shape, -2), (pipe_air * shape, -4))


@shot("creatures", "funnel_spray", 2)
def funnel_spray(rng: Rng, i: int) -> np.ndarray:
    """沸水喷出来，从左扫到右。"""
    seconds = 1.7
    shape = env([(0, 0), (0.05, 1), (1.4, 0.8), (seconds, 0)], seconds)
    water = band(noise(rng, seconds, -2), 250, 9000) * wander(rng, seconds, 24, 0.55, 1)
    foam = bubbles(rng, seconds, 620, 350, 3200)
    return mix((water * shape, 0), (foam * shape, -1), (through(noise(rng, seconds, -4) * shape, tank(rng)), -6))


@shot("creatures", "funnel_dump", 2)
def funnel_dump(rng: Rng, i: int) -> np.ndarray:
    """半箱水扣下来，砸在地上往四面推。"""
    return mix((splash(rng, 1.7, 1.0), 0), (thump(34, 120, 0.6), 0), (through(tap(rng, 6), tank(rng)), -3), (sizzle(rng, 1.3) * decay(1.3, 1.3, 0.1), -9, 0.15))


@shot("creatures", "funnel_shove", 2)
def funnel_shove(rng: Rng, i: int) -> np.ndarray:
    return mix((whoosh(rng, 0.4, 130, 520, 0.7), 0), (slosh(rng, 0.5, 80, 500), -2, 0.1))


@looped("creatures", "funnel_drink", 5.4, 0.4)
def funnel_drink(rng: Rng, seconds: float) -> np.ndarray:
    """仰着头接雨，每 0.9 秒咽一口。"""
    out = bubbles(rng, seconds, 40, 200, 1300) * 0.15
    gulp = through(bubbles(rng, 0.3, [(0, 60), (0.3, 10)], 90, 300) * decay(0.3, 0.3, 0.02), tank(rng))
    return mix((knocks(rng, seconds, np.arange(0.3, seconds - 0.4, 0.9), gulp, 1.5), 0), (out, -11))


@shot("creatures", "funnel_hurt", 4)
def funnel_hurt(rng: Rng, i: int) -> np.ndarray:
    """水箱当的一声，水往反方向荡，过半秒荡回来。"""
    seconds = 0.45
    moan = growl(rng, seconds, [(0, 74), (seconds, 52)], [(260, 0.25, 0), (640, 0.2, -7)], 0.7, 0.7, 0.8)
    moan *= env([(0, 0), (0.08, 1), (seconds, 0)], seconds)
    return mix((through(tap(rng, 1.4), tank(rng)), 0), (slosh(rng, 0.5, 80, 600), -2, 0.03), (moan, -5, 0.05), (slosh(rng, 0.4, 80, 500), -9, 0.5))


@shot("creatures", "funnel_shatter", 1)
def funnel_shatter(rng: Rng, i: int) -> np.ndarray:
    """胸口的玻璃管碎了，水从指缝里喷。"""
    shards = knocks(rng, 0.7, moments(rng, 0.7, [(0, 160), (0.7, 6)]), strike(rng, bar(rng, 2700, 5), 0.12, 0.12, -1))
    leak = band(noise(rng, 1.8, -1), 600, 7000) * env([(0, 0), (0.05, 1), (1.8, 0)], 1.8)
    return mix((shards, 0), (leak, -5), (bubbles(rng, 1.8, 260, 300, 2200) * decay(1.8, 1.8), -5))


@shot("creatures", "funnel_fall", 2)
def funnel_fall(rng: Rng, i: int) -> np.ndarray:
    """连人带水箱倒下去。"""
    return mix((through(tap(rng, 4), tank(rng)), 0), (thump(34, 110, 0.55), 1), (splash(rng, 1.1, 0.8), -5, 0.03), (slosh(rng, 0.7, 70, 400), -5, 0.3))


@shot("creatures", "funnel_death", 2)
def funnel_death(rng: Rng, i: int) -> np.ndarray:
    """跪下去，像吐又吐不出来，水从口里慢慢流完，漏斗磕在地上。"""
    seconds = 3.0
    retch = growl(rng, seconds, [(0, 66), (1, 58), (seconds, 34)], [(230, 0.3, 0), (560, 0.2, -6)], 0.9, 0.9, 1.0)
    heave = sum(np.exp(-(((clock(seconds) - at) / 0.24) ** 2)) * size for at, size in ((0.4, 1), (1.2, 0.9), (2.1, 0.6)))
    run = bubbles(rng, seconds, [(0, 80), (1, 300), (seconds, 30)], 130, 1100) * env([(0, 0.2), (1, 1), (seconds, 0.1)], seconds)
    ring = strike(rng, plate(rng, 210, 40, 1.6, 5500), 0.7, 0.9, -1.5)
    return mix((retch * heave, 0), (through(run, tank(rng)), -3), (run, -7), (funnel_fall(rng, i), -1, 3.55), (ring, -5, 3.75))


# ---- 添煤的：炉膛和活塞 ----


def furnace(rng: Rng) -> np.ndarray:
    return body(rng, plate(rng, rng.uniform(80, 94), 64, 1.4, 6000), 0.42, 0.6, -1.5, 0.4)


def fire(rng: Rng, seconds: float) -> np.ndarray:
    """炉火：低的呼呼声里夹着煤爆。"""
    flame = band(noise(rng, seconds, -4), 45, 1600) * wander(rng, seconds, 13, 0.35, 1)
    pops = knocks(rng, seconds, moments(rng, seconds, 26), tap(rng, 0.6), 8)
    return mix((flame, 0), (pops, -7))


def piston(rng: Rng, seconds: float = 0.3) -> np.ndarray:
    return jet(rng, seconds, 1900, 0.8) * decay(seconds, seconds, 0.01)


@shot("creatures", "stoker_step", 4)
def stoker_step(rng: Rng, i: int) -> np.ndarray:
    """双拳一起砸地，炉门弹开一条缝又合上。"""
    door = strike(rng, plate(rng, 300, 40, 1.8, 7000), 0.16, 0.8, -1)
    return mix((thump(42, 120, 0.3), 0), (through(tap(rng, 2.5), furnace(rng)), -2), (door, -8, 0.13), (piston(rng, 0.2), -13, 0.05))


@shot("creatures", "stoker_alert", 2)
def stoker_alert(rng: Rng, i: int) -> np.ndarray:
    """窥孔盖转开，一左一右；炉条牙上下错着嚼；铁锹在地上拖一道。"""
    lid = strike(rng, plate(rng, 420, 30, 2, 7000), 0.12, 0.5, -1)
    seconds = 0.6
    grind = groan(rng, furnace(rng), seconds, [(0, 30), (seconds, 55)], [(0, 0.4), (0.3, 1), (seconds, 0)], 0.6)
    return mix((lid, -4), (lid, -2, 0.18), (grind, 0, 0.35), (fire(rng, 1.1) * env([(0, 0.1), (0.7, 1), (1.1, 0)], 1.1), -4, 0.2))


@shot("creatures", "stoker_windup", 3)
def stoker_windup(rng: Rng, i: int) -> np.ndarray:
    """憋劲：活塞压到底，烟囱盖啪啪顶开，炉膛里吼起来。"""
    seconds = 1.0
    roar = growl(rng, seconds, [(0, 38), (seconds, 58)], [(150, 0.35, 0), ([(0, 330), (seconds, 560)], 0.25, -4)], 0.8, 0.9)
    rise = env([(0, 0.1), (0.85, 1), (seconds, 0.5)], seconds)
    caps = knocks(rng, seconds, np.array([0.35, 0.55, 0.7, 0.8]), strike(rng, plate(rng, 330, 26, 2, 6000), 0.1, 0.6, -1), 2)
    return mix((roar * rise, 0), (fire(rng, seconds) * rise, -2), (caps, -5))


@shot("creatures", "stoker_ram", 2)
def stoker_ram(rng: Rng, i: int) -> np.ndarray:
    """贴着地冲过来：两拳交替刨，一下比一下急。"""
    seconds = 1.6
    beats = np.cumsum(np.linspace(0.26, 0.13, 8)) - 0.2
    pounds = knocks(rng, seconds, beats, mix((thump(44, 120, 0.22), 0), (through(tap(rng, 2.2), furnace(rng)), -2)), 1.5)
    return mix((pounds, 0), (fire(rng, seconds) * env([(0, 0.3), (1.1, 1), (seconds, 0)], seconds), -5))


@shot("creatures", "stoker_shovel", 3)
def stoker_shovel(rng: Rng, i: int) -> np.ndarray:
    """铁锹擦着地抡过来，带一串火星。"""
    blade = body(rng, plate(rng, 390, 46, 2, 9500), 0.3, 0.45, -0.5)
    scrape = fit(through(noise(rng, 0.34, -1) * np.abs(wander(rng, 0.34, 45, -1, 1)), blade), 0.34)
    return mix((scrape * env([(0, 0.1), (0.2, 1), (0.34, 0.2)], 0.34), -2), (whoosh(rng, 0.45, 140, 700, 0.6), 0), (through(tap(rng, 0.6), blade), -5, 0.3))


@shot("creatures", "stoker_slam", 3)
def stoker_slam(rng: Rng, i: int) -> np.ndarray:
    """整个炉子摔下来：轰。煤和铁一起跳。"""
    coal = knocks(rng, 0.7, moments(rng, 0.7, [(0, 130), (0.7, 6)]), strike(rng, plate(rng, 620, 16, highest=5000), 0.03, 0.8, -2))
    return mix((thump(32, 130, 0.6, 0.045), 1), (through(tap(rng, 2.6), furnace(rng)), 0), (coal, -9, 0.04))


@shot("creatures", "stoker_breath", 2)
def stoker_breath(rng: Rng, i: int) -> np.ndarray:
    """往前一顶，火和煤渣一起吐出来。"""
    seconds = 2.1
    shape = env([(0, 0), (0.08, 1), (1.7, 0.8), (seconds, 0)], seconds)
    blaze = band(noise(rng, seconds, -2.5), 90, 7000) * wander(rng, seconds, 26, 0.45, 1)
    throat = growl(rng, seconds, [(0, 62), (seconds, 44)], [(170, 0.4, 0), (480, 0.3, -4)], 0.9, 1.2)
    return mix((blaze * shape, 0), (throat * shape, -2), (knocks(rng, seconds, moments(rng, seconds, 60), tap(rng, 0.7), 7) * shape, -7))


@shot("creatures", "stoker_inhale", 2, fade_in=0.05)
def stoker_inhale(rng: Rng, i: int) -> np.ndarray:
    """先猛吸一口，周围的汽全往炉门里去。"""
    seconds = 1.25
    draw = sweep(noise(rng, seconds, -1), [(0, 260), (1.05, 1500), (seconds, 900)], 0.6)
    hum = fit(through(noise(rng, seconds, -3), furnace(rng)), seconds)
    shape = env([(0, 0.05), (1.05, 1), (seconds, 0)], seconds)
    return mix((draw * shape, 0), (hum * shape, -3))


@shot("creatures", "stoker_quench", 2)
def stoker_quench(rng: Rng, i: int) -> np.ndarray:
    """雨一落身上，全身炸起白汽：嗤——！"""
    seconds = 1.6
    shape = env([(0, 0), (0.05, 1), (rng.uniform(0.4, 0.8), rng.uniform(0.35, 0.7)), (seconds, 0)], seconds)
    return mix((sizzle(rng, seconds, rng.uniform(1300, 2300)) * shape, 0), (band(noise(rng, seconds, -2), 250, 4500) * shape, rng.uniform(-4, 2)), (thump(50, 130, 0.3), rng.uniform(-6, -1)))


@shot("creatures", "stoker_door", 3)
def stoker_door(rng: Rng, i: int) -> np.ndarray:
    """炉门砰地关紧。"""
    return mix((through(tap(rng, 1.2), furnace(rng)), 0), (thump(58, 170, 0.22), 0), (strike(rng, plate(rng, 300, 40, 1.8, 7000), 0.2, 0.6, -1), -4))


@looped("creatures", "stoker_sleep", 10.2, 0.6)
def stoker_sleep(rng: Rng, seconds: float) -> np.ndarray:
    """趴在煤堆上，炉火一明一暗，每次呼气烟囱盖啪一下。"""
    breath = 0.18 + 0.82 * np.maximum(np.sin(2 * np.pi * clock(seconds) / 5.1), 0) ** 1.5
    cap = strike(rng, plate(rng, 350, 26, 2, 6000), 0.1, 0.6, -1)
    return mix((fire(rng, seconds) * breath, 0), (knocks(rng, seconds, np.array([1.4, 1.62, 6.5, 6.72]), cap, 2), -8))


@shot("creatures", "stoker_hurt", 4)
def stoker_hurt(rng: Rng, i: int) -> np.ndarray:
    """炉门一震，肩窝的活塞漏一口汽，炉膛里闷哼。"""
    seconds = 0.4
    grunt = growl(rng, seconds, [(0, 60), (seconds, 40)], [(160, 0.35, 0), (430, 0.25, -4)], 0.8, 0.9)
    return mix((through(tap(rng, 1), furnace(rng)), -1), (grunt * env([(0, 0), (0.05, 1), (seconds, 0)], seconds), 0, 0.03), (piston(rng), -5, 0.05))


@shot("creatures", "stoker_death", 2)
def stoker_death(rng: Rng, i: int) -> np.ndarray:
    """活塞一根根泄气，火从里面暗下去，站着停住；过一秒，膝盖才弯，轰。"""
    seconds = 3.4
    out = fire(rng, seconds) * env([(0, 1), (1.6, 0.35), (seconds, 0)], seconds)
    sigh = growl(rng, 1.8, [(0, 52), (1.8, 24)], [(140, 0.4, 0), (360, 0.25, -5)], 0.9, 1.3) * env([(0, 0), (0.2, 1), (1.8, 0)], 1.8)
    pistons = [(piston(rng, 0.7), -7.0 - k, 0.3 + 0.42 * k) for k in range(5)]
    settle = groan(rng, furnace(rng), 0.8, [(0, 26), (0.8, 8)], [(0, 0.5), (0.8, 0)])
    return mix((out, -3), (sigh, -1), *pistons, (settle, -5, 2.6), (stoker_slam(rng, i), 1, 3.55))


# ---- 老汽包：一整只大锅炉 ----


def drum(rng: Rng) -> np.ndarray:
    return body(rng, plate(rng, rng.uniform(36, 42), 80, 1.3, 3800), 1.6, 2.1, -2.2, 0.5)


@shot("creatures", "drum_creak", 3, fade_in=0.05)
def drum_creak(rng: Rng, i: int) -> np.ndarray:
    """装废锅炉：筒圈之间极轻地吱一声。"""
    return groan(rng, drum(rng), 1.4, [(0, 9), (0.7, 26), (1.4, 12)], [(0, 0.1), (0.7, 1), (1.4, 0)], 0.6)


@shot("creatures", "drum_groan", 3, fade_in=0.05)
def drum_groan(rng: Rng, i: int) -> np.ndarray:
    """醒、起手：整只筒身吃上劲，水在里面一涌。"""
    seconds = 2.0
    bend = groan(rng, drum(rng), seconds, [(0, 12), (1.4, 40), (seconds, 20)], [(0, 0.1), (1.4, 1), (seconds, 0)])
    return mix((bend, 0), (slosh(rng, 1.4, 50, 300), -4, 0.4), (jet(rng, 0.8, 1300) * decay(0.8, 0.8, 0.2), -14, 0.9))


@shot("creatures", "drum_step", 4)
def drum_step(rng: Rng, i: int) -> np.ndarray:
    """一只靴子落下，台面凹一下，筒身跟着嗡。"""
    return mix((thump(28, 90, 0.6, 0.05), 1), (through(tap(rng, 5), drum(rng)), -2), (splash(rng, 0.5, 0.5), -12, 0.02))


@shot("creatures", "drum_slam", 2)
def drum_slam(rng: Rng, i: int) -> np.ndarray:
    """坐下、踩实、冲撞：台面整个一沉。"""
    return mix((thump(24, 100, 1.0, 0.07), 2), (through(tap(rng, 3.5), drum(rng)), 0), (through(tap(rng, 1), furnace(rng)), -5))


@shot("creatures", "drum_hurt", 4)
def drum_hurt(rng: Rng, i: int) -> np.ndarray:
    """咚，像敲空桶。"""
    return mix((through(tap(rng, 1.6), drum(rng)), 0), (thump(46, 130, 0.25), -3))


@shot("creatures", "drum_vent", 2)
def drum_vent(rng: Rng, i: int) -> np.ndarray:
    """侧阀喷汽、爆缝漏气。"""
    seconds = 2.2
    shape = env([(0, 0), (0.05, 1), (1.7, 0.7), (seconds, 0)], seconds)
    return mix((jet(rng, seconds, 2100, 1.3) * shape, 0), (fit(through(noise(rng, seconds, -3), drum(rng)), seconds) * shape, -3))


@shot("creatures", "drum_burst", 1)
def drum_burst(rng: Rng, i: int) -> np.ndarray:
    """一条环缝从底往上崩开，铆钉排着队飞出去。"""
    pops = knocks(rng, 0.9, np.linspace(0, 0.75, 22), nail(rng), 3)
    return mix((drum_slam(rng, 0), 0), (pops, -3), (drum_vent(rng, 0), -2, 0.1), (squelch(rng, 0.8, 80, 1300), -4, 0.3))


@shot("creatures", "drum_death", 1)
def drum_death(rng: Rng, i: int) -> np.ndarray:
    """四道缝一起松开，泄了很久，汽笛从高音拖到没有声音，腿一条条跪下去。"""
    seconds = 7.5
    leak = jet(rng, seconds, 1700, 1.3) * env([(0, 0), (0.1, 1), (3, 0.5), (seconds, 0)], seconds)
    # 汽笛是三个音叠着吹的，汽多音少；压力不稳，音高跟着往下掉、发抖
    whistle = np.zeros(clock(seconds).size)
    sag = np.interp(clock(seconds), [0, 0.6, 2, 5.5, seconds], [0.7, 1, 0.9, 0.42, 0.2])
    sag *= 1 + 0.03 * wander(rng, seconds, 7, -1, 1)
    for pitch in (330, 392, 494):
        f = pitch * rng.uniform(0.99, 1.01) * sag
        reed = np.tanh(1.5 * np.sin(2 * np.pi * np.cumsum(f) / SR)) * wander(rng, seconds, 22, 0.35, 1)
        curve = [(t, float(np.interp(t, clock(seconds), f))) for t in np.linspace(0, seconds, 24)]
        whistle += 0.35 * reed + sweep(noise(rng, seconds, 0), curve, 0.12)
    whistle *= env([(0, 0), (0.5, 0.8), (3, 0.6), (seconds, 0)], seconds)
    knees = [(drum_step(rng, k), -3.0, 2.6 + 1.15 * k) for k in range(4)]
    return mix((leak, -3), (whistle, -6), *knees, (drum_groan(rng, 0), -4, 0.4))
