"""
湿檐旧王。十二米长，倒挂在石拱里：一只很大的喉咙，八条全是吸盘的腕，抓着石头。
它的声音全带着桥拱的回声，低到胸口能觉出来，上面盖一层水。
"""

from __future__ import annotations

import numpy as np

from .core import (
    Curve, Rng, SR, band, body, bubble, bubbles, clock, decay, env, fit, growl, jet, mix, moments, noise, plate,
    reverb, room, scatter, sizes, sizzle, slips, splash, squelch, strike, sweep, tap, through, thump, wander, whoosh,
)
from .registry import looped, shot

# 喉咙的几个共鸣，赫兹、半宽几个八度、分贝。嘴张大时整体往上挪
THROAT = ((92, 0.4, 0.0), (215, 0.28, -2.0), (470, 0.22, -7.0), (980, 0.25, -14.0), (2300, 0.4, -24.0))


def voice(rng: Rng, seconds: float, pitch: Curve, open_: Curve, rough: float = 0.8, breath: float = 0.5, wet: float = 0.7) -> np.ndarray:
    """open_ 是嘴张多大，1 是平常。"""
    formants = [([(t, f * scale) for t, scale in open_], width, level) for f, width, level in THROAT]
    deep = growl(rng, seconds, pitch, formants, rough, breath, wet)
    # 再叠一个低五度的，像两副声带，一大一小
    under = growl(rng, seconds, [(t, f * 0.667) for t, f in pitch], formants, rough, breath, 0)
    return mix((deep, 0), (under, -3))


def arch(rng: Rng, x: np.ndarray, wet: float = -8) -> np.ndarray:
    """石拱里的回声。"""
    return reverb(x, room(rng, 2.4, 2.2, 0.5), wet)


def stone(rng: Rng) -> np.ndarray:
    return body(rng, plate(rng, 74, 40, 1.8, 4800), 0.16, 0.28, -2, 0.35)


def sucker(rng: Rng) -> np.ndarray:
    """一只吸盘离开石头：啵。"""
    size = rng.uniform(0, 1)
    pop = bubble(520 - 330 * size, 0.035 + 0.05 * size, 1.4)
    return mix((pop, 0), (band(noise(rng, 0.02, -1), 500, 4000) * decay(0.02, 0.02), -7))


def suckers(rng: Rng, seconds: float, rate: float | Curve) -> np.ndarray:
    out = np.zeros(clock(seconds).size)
    share = rate / 8 if isinstance(rate, (int, float)) else [(t, r / 8) for t, r in rate]
    for _ in range(8):
        at = moments(rng, seconds, share)
        if at.size:
            out += scatter(seconds, at, sizes(rng, at.size, 5), sucker(rng))
    return out


def rubble(rng: Rng, seconds: float, rate: Curve) -> np.ndarray:
    """碎石往下掉。"""
    out = np.zeros(clock(seconds).size)
    for _ in range(6):
        at = moments(rng, seconds, [(t, r / 6) for t, r in rate])
        if at.size:
            pebble = strike(rng, plate(rng, rng.uniform(260, 700), 16, highest=6000), 0.04, 0.8, -1)
            out += scatter(seconds, at, sizes(rng, at.size, 7), pebble)
    return out


@shot("king", "king_breath", 4, fade_in=0.1)
def king_breath(rng: Rng, i: int) -> np.ndarray:
    """挂在拱里喘：很慢，带水，几乎只有低频。"""
    seconds = rng.uniform(2.6, 3.4)
    x = voice(rng, seconds, [(0, 36), (seconds * 0.4, 42), (seconds, 31)], [(0, 0.85), (seconds * 0.4, 1.05), (seconds, 0.8)], 0.9, 0.9, 0.9)
    return arch(rng, x * env([(0, 0), (seconds * 0.35, 1), (seconds * 0.7, 0.4), (seconds, 0)], seconds))


@looped("king", "king_asleep", 11.4, 1.0)
def king_asleep(rng: Rng, seconds: float) -> np.ndarray:
    """睡着：很久才喘一口，从桥拱深处滚出来，吸盘偶尔松一只又吸住。走近了才觉出是活的。"""
    out = [(suckers(rng, seconds, 0.9), -12)]
    for i, at in enumerate((0.6, 6.0)):
        out.append((king_breath(rng, i), 0, at))
    return fit(mix(*out), seconds)


@shot("king", "king_wake", 1, fade_in=0.2)
def king_wake(rng: Rng, i: int) -> np.ndarray:
    """醒：先是眼皮一只只湿着翻开，然后喉咙从最底下起来，四条腕垂下来滴水。"""
    lids = [(squelch(rng, 0.22, 300, 2400), -13.0 - k * 0.7, 0.2 + 0.23 * k) for k in range(5)]
    seconds = 3.0
    rise = voice(rng, seconds, [(0, 27), (1.6, 46), (seconds, 34)], [(0, 0.8), (1.6, 1.4), (seconds, 0.9)])
    drip = bubbles(rng, 2.5, 16, 500, 2200)
    return arch(rng, mix(*lids, (rise * env([(0, 0), (1.5, 1), (seconds, 0)], seconds), 0, 0.9), (drip, -17, 1.6)), -7)


@shot("king", "king_roar", 3, fade_in=0.02)
def king_roar(rng: Rng, i: int) -> np.ndarray:
    """换段、断腕、脱身：压不住的一嗓子。"""
    seconds = rng.uniform(2.1, 2.6)
    x = voice(rng, seconds, [(0, 44), (0.35, 74), (1.2, 60), (seconds, 36)], [(0, 0.9), (0.35, 1.7), (1.3, 1.35), (seconds, 0.9)], 1.0, 0.7, 0.5)
    return arch(rng, x * env([(0, 0), (0.12, 0.8), (0.4, 1), (1.4, 0.6), (seconds, 0)], seconds), -7)


@shot("king", "king_hurt", 5)
def king_hurt(rng: Rng, i: int) -> np.ndarray:
    """挨打：短的一声闷哼，腕缩起来卷一圈。"""
    seconds = rng.uniform(0.5, 0.75)
    pitch = rng.uniform(48, 62)
    x = voice(rng, seconds, [(0, pitch * 1.3), (0.1, pitch), (seconds, pitch * 0.65)], [(0, 1.5), (seconds, 0.9)], 0.9, 0.6, 0.6)
    curl = suckers(rng, 0.4, 30)
    return arch(rng, mix((x * env([(0, 0), (0.04, 1), (seconds, 0)], seconds), 0), (curl, -11, 0.1)), -11)


# ---- 起手：每种听得出不一样 ----


@shot("king", "king_sweep_windup", 2, fade_in=0.03)
def king_sweep_windup(rng: Rng, i: int) -> np.ndarray:
    """横扫起手：腕从水里拖起来，带一串水，筋绷紧。"""
    seconds = 1.15
    lift = splash(rng, 0.9, 0.4) * env([(0, 0.2), (0.5, 1), (0.9, 0)], 0.9)
    sinew = fit(through(slips(rng, seconds, [(0, 26), (seconds, 100)]), body(rng, plate(rng, 150, 22, highest=2000), 0.09, 0.14, -3)), seconds)
    throat = voice(rng, seconds, [(0, 34), (seconds, 52)], [(0, 0.8), (seconds, 1.2)])
    rise = env([(0, 0.15), (seconds, 1)], seconds)
    return mix((lift, -3), (sinew * rise, -5), (throat * rise, 0))


@shot("king", "king_sweep", 3)
def king_sweep(rng: Rng, i: int) -> np.ndarray:
    """贴着水扫过来：一大片风，水被犁开，尖上最快。"""
    air = whoosh(rng, 0.95, 60, 520, 0.68)
    plough = band(noise(rng, 0.95, -2), 200, 6000) * env([(0, 0), (0.6, 1), (0.95, 0)], 0.95)
    return mix((air, 0), (plough, -3), (splash(rng, 0.8, 0.6), -4, 0.55), (whoosh(rng, 0.3, 500, 1700, 0.6), -7, 0.5))


@shot("king", "king_pound_windup", 2, fade_in=0.03)
def king_pound_windup(rng: Rng, i: int) -> np.ndarray:
    """砸桩起手：腕整条竖起来，水往下淌，停一拍——什么声都没了。"""
    seconds = 1.05
    throat = voice(rng, seconds, [(0, 30), (seconds, 64)], [(0, 0.8), (seconds, 1.5)])
    pour = bubbles(rng, seconds, [(0, 240), (seconds, 60)], 350, 2400)
    rise = env([(0, 0.1), (0.9, 1), (seconds, 0)], seconds)
    return mix((throat * rise, 0), (pour * rise, -8), (suckers(rng, seconds, [(0, 40), (seconds, 6)]), -9))


@shot("king", "king_pound", 3)
def king_pound(rng: Rng, i: int) -> np.ndarray:
    """触腕砸石头：地跟着沉一下，石板裂开，水和碎石一起跳。"""
    slab = through(tap(rng, 2.0), stone(rng))
    slap = band(noise(rng, 0.06, -1), 200, 5000) * decay(0.06, 0.06)
    dry = mix(
        (thump(27, 130, 0.85, 0.055), 2), (slab, 0), (slap, -2), (rubble(rng, 1.0, [(0, 120), (1, 5)]), -8, 0.03),
        (splash(rng, 0.9, 0.8), -6, 0.02),
    )
    return arch(rng, dry, -13)


@shot("king", "king_unstick", 3)
def king_unstick(rng: Rng, i: int) -> np.ndarray:
    """吸盘粘在石板上，拔：啵啵啵啵，最后整条扯开。"""
    pull = suckers(rng, 0.9, [(0, 8), (0.8, 95), (0.9, 0)])
    return mix((pull, 0), (squelch(rng, 0.4, 120, 2200), -1, 0.72), (thump(60, 140, 0.2), -5, 0.8))


@shot("king", "king_grab", 2)
def king_grab(rng: Rng, i: int) -> np.ndarray:
    """卷住人：湿的一圈圈勒紧。"""
    seconds = 0.8
    coil = squelch(rng, seconds, 110, 1700) * env([(0, 0.2), (0.3, 1), (seconds, 0.2)], seconds)
    return mix((whoosh(rng, 0.35, 160, 800, 0.8), -4), (coil, 0, 0.2), (suckers(rng, 0.6, 50), -6, 0.35), (thump(55, 130, 0.25), -2, 0.25))


@shot("king", "king_throw", 2)
def king_throw(rng: Rng, i: int) -> np.ndarray:
    return mix((voice(rng, 0.7, [(0, 48), (0.7, 66)], [(0, 1), (0.7, 1.5)]) * env([(0, 0), (0.5, 1), (0.7, 0)], 0.7), 0), (whoosh(rng, 0.5, 120, 900, 0.6), 0, 0.35))


@shot("king", "king_ink_windup", 2, fade_in=0.05)
def king_ink_windup(rng: Rng, i: int) -> np.ndarray:
    """墨囊鼓起来：越撑越紧，里面咕噜着往上顶。"""
    seconds = 1.7
    swell = bubbles(rng, seconds, [(0, 25), (seconds, 230)], 90, 620)
    skin = sweep(noise(rng, seconds, -1), [(0, 180), (seconds, 760)], 0.18)
    rise = env([(0, 0.1), (1.55, 1), (seconds, 0.2)], seconds)
    throat = voice(rng, seconds, [(0, 29), (seconds, 44)], [(0, 0.7), (seconds, 1.0)])
    return mix((swell * rise, 0), (skin * rise, -6), (throat * rise, -3))


@shot("king", "king_ink", 2)
def king_ink(rng: Rng, i: int) -> np.ndarray:
    """墨汽喷出来，三秒，稠的。"""
    seconds = 3.2
    shape = env([(0, 0), (0.06, 1), (2.7, 0.8), (seconds, 0)], seconds)
    thick = band(noise(rng, seconds, -2.5), 90, 6000) * wander(rng, seconds, 22, 0.45, 1)
    spit = bubbles(rng, seconds, 320, 140, 1500)
    return arch(rng, mix((thick * shape, 0), (spit * shape, -2), (jet(rng, seconds, 1500, 1) * shape, -6)), -14)


@shot("king", "king_quake_windup", 2, fade_in=0.05)
def king_quake_windup(rng: Rng, i: int) -> np.ndarray:
    """抖桥起手：所有腕同时收紧，拱石被扒得吱吱响，灰先往下掉。"""
    seconds = 1.5
    grind = fit(through(slips(rng, seconds, [(0, 22), (seconds, 80)], 0.6), stone(rng)), seconds)
    throat = voice(rng, seconds, [(0, 28), (seconds, 70)], [(0, 0.8), (seconds, 1.6)], 1.0)
    rise = env([(0, 0.1), (seconds, 1)], seconds)
    return mix((throat * rise, 0), (grind * rise, -2), (rubble(rng, seconds, [(0, 4), (seconds, 60)]), -9))


@shot("king", "king_quake", 2)
def king_quake(rng: Rng, i: int) -> np.ndarray:
    """整座桥一震，拱石一块块往水里掉。"""
    falls = [
        (mix((thump(36, 130, 0.5), 0), (through(tap(rng, 2), stone(rng)), -2), (splash(rng, 0.9, 0.8), -2)), float(rng.uniform(-9, -3)), float(at))
        for at in np.sort(rng.uniform(0.45, 1.6, 5))
    ]
    roll = band(noise(rng, 2.2, -6), 24, 160) * env([(0, 1), (0.8, 0.5), (2.2, 0)], 2.2)
    dry = mix((thump(23, 95, 1.2, 0.08), 2), (through(tap(rng, 4), stone(rng)), 0), (roll, -3), (rubble(rng, 2.0, [(0, 160), (2, 4)]), -8), *falls)
    return arch(rng, dry, -9)


# ---- 被拽下来 ----


@shot("king", "king_slip", 5)
def king_slip(rng: Rng, i: int) -> np.ndarray:
    """一条腕抓不住了：吸盘一排排脱落，指甲一样的硬皮刮过石头。"""
    seconds = 0.8
    scrape = fit(through(slips(rng, seconds, [(0, 130), (seconds, 40)], 0.5), stone(rng)), seconds)
    fall = env([(0, 0.3), (0.2, 1), (seconds, 0)], seconds)
    return arch(rng, mix((suckers(rng, seconds, [(0, 130), (seconds, 10)]), 0), (scrape * fall, -4), (thump(50, 110, 0.3), -5, 0.1)), -14)


@shot("king", "king_tearing", 2, fade_in=0.02)
def king_tearing(rng: Rng, i: int) -> np.ndarray:
    """支撑的腕要断了：筋绷到头，一股一股地崩，越来越密。"""
    seconds = 0.95
    rise = env([(0, 0.15), (seconds, 1)], seconds)
    grip = fit(through(slips(rng, seconds, [(0, 26), (seconds, 120)], 0.5), stone(rng)), seconds)
    fibre = squelch(rng, seconds, 160, 2400)
    snaps = suckers(rng, seconds, [(0, 14), (seconds, 150)])
    throat = voice(rng, seconds, [(0, 46), (seconds, 92)], [(0, 0.9), (seconds, 1.7)], 1.0, 0.5)
    return mix((grip * rise, -2), (fibre * rise, -3), (snaps * rise, -5), (throat * rise, -1))


@looped("king", "king_tethered", 6.4, 0.6)
def king_tethered(rng: Rng, seconds: float) -> np.ndarray:
    """被钢缆绷住，出不了招：钢缆一阵阵吃劲，喉咙里压着，腕抓着石头不放。"""
    pull = 0.35 + 0.65 * np.abs(np.sin(np.pi * clock(seconds) / 1.7))
    cable = fit(through(slips(rng, seconds, [(0, 24), (seconds, 24)], 0.7), body(rng, plate(rng, 120, 50, 2, 5000), 0.4, 0.6, -1.5)), seconds)
    strain = voice(rng, seconds, [(0, 40), (seconds, 40)], [(0, 0.95), (seconds, 0.95)], 1.0, 0.8, 0.6)
    return mix((strain * pull, 0), (cable * pull, -5), (suckers(rng, seconds, 12) * pull, -10))


@shot("king", "king_drag", 1, fade_in=0.05)
def king_drag(rng: Rng, i: int) -> np.ndarray:
    """钢缆绷直，头先被拉歪，腕还抓着：一整段较劲，越来越高。"""
    seconds = 4.6
    cable = fit(through(slips(rng, seconds, [(0, 14), (2.5, 34), (4.4, 70), (seconds, 30)], 0.5), body(rng, plate(rng, 120, 50, 2, 5000), 0.4, 0.6, -1.5)), seconds)
    strain = voice(rng, seconds, [(0, 36), (2, 48), (4.3, 82), (seconds, 60)], [(0, 0.9), (4.3, 1.8), (seconds, 1.3)], 1.0, 0.6, 0.5)
    rise = env([(0, 0.15), (1, 0.45), (4.3, 1), (seconds, 0.3)], seconds)
    popping = suckers(rng, seconds, [(0, 6), (4.4, 110), (seconds, 40)])
    return arch(rng, mix((strain * rise, 0), (cable * rise, -4), (popping * rise, -6)), -10)


@shot("king", "king_keystone", 1)
def king_keystone(rng: Rng, i: int) -> np.ndarray:
    """最后一条腕把拱石抠下来一块。"""
    return arch(rng, mix((through(tap(rng, 1.2), stone(rng)), 0), (thump(40, 140, 0.4), 0), (rubble(rng, 1.2, [(0, 190), (1.2, 5)]), -3)), -10)


@shot("king", "king_crash", 1)
def king_crash(rng: Rng, i: int) -> np.ndarray:
    """整个头砸进浅水里，水往四面推出去五米，又落回来。"""
    rain = bubbles(rng, 2.6, [(0, 60), (0.7, 520), (2.6, 15)], 450, 3600) * env([(0, 0), (0.6, 1), (2.6, 0)], 2.6)
    wash = band(noise(rng, 3.0, -2.5), 120, 5000) * env([(0, 0), (0.15, 1), (1, 0.4), (3, 0)], 3.0)
    dry = mix(
        (thump(21, 120, 1.5, 0.09), 3), (splash(rng, 2.0, 1.0), 0), (through(tap(rng, 6), stone(rng)), -2), (wash, -3, 0.05),
        (rain, -7, 0.3), (squelch(rng, 0.7, 70, 900), -3, 0.02),
    )
    return arch(rng, dry, -12)


@shot("king", "king_soften", 1, fade_in=0.05)
def king_soften(rng: Rng, i: int) -> np.ndarray:
    """雨淋软：角质起泡、翘起来，滋滋地；额甲三片依次翻开。"""
    seconds = 5.4
    fry = sizzle(rng, seconds, 1100) * env([(0, 0), (0.8, 1), (4, 0.7), (seconds, 0)], seconds)
    blister = bubbles(rng, seconds, 110, 130, 900) * env([(0, 0), (1.5, 1), (seconds, 0.2)], seconds)
    moan = voice(rng, seconds, [(0, 62), (2, 44), (seconds, 30)], [(0, 1.4), (seconds, 0.8)], 1.0, 0.8, 0.9)
    moan *= env([(0, 0), (0.5, 1), (2.4, 0.5), (seconds, 0)], seconds)
    horn = body(rng, plate(rng, 230, 30, 2.2, 5000), 0.1, 0.16, -1)
    plates = [(mix((through(tap(rng, 0.8), horn), 0), (squelch(rng, 0.45, 130, 2000), -1)), -4.0, at) for at in (3.0, 3.8, 4.7)]
    return mix((fry, -6), (blister, -4), (moan, 0), *plates)


@looped("king", "king_exposed", 7.2, 0.8)
def king_exposed(rng: Rng, seconds: float) -> np.ndarray:
    """神经冠露在外面：湿的，一抽一抽，喘不上来。"""
    beat = np.maximum(np.sin(2 * np.pi * clock(seconds) / 1.2), 0) ** 3
    twitch = bubbles(rng, seconds, 130, 160, 1500) * (0.15 + 0.85 * beat)
    pulse = band(noise(rng, seconds, -4), 38, 260) * (0.1 + 0.9 * beat)
    gasp = voice(rng, seconds, [(0, 41), (seconds, 41)], [(0, 1.1), (seconds, 1.1)], 1.0, 1.4, 0.9)
    return mix((twitch, -4), (pulse, 0), (gasp * (0.1 + 0.9 * np.roll(beat, 9000)), -2))


@shot("king", "king_retreat", 1)
def king_retreat(rng: Rng, i: int) -> np.ndarray:
    """拖着自己爬回去，身后一道宽水痕。"""
    seconds = 3.6
    drag = band(noise(rng, seconds, -2.5), 110, 3800) * (0.2 + 0.8 * np.abs(np.sin(np.pi * clock(seconds) / 1.2)))
    flesh = squelch(rng, seconds, 90, 1200) + 0.4 * suckers(rng, seconds, 34)
    anger = voice(rng, seconds, [(0, 40), (2.4, 58), (seconds, 36)], [(0, 1), (2.4, 1.4), (seconds, 0.9)])
    return mix((drag * env([(0, 0), (0.3, 1), (seconds, 0)], seconds), -3), (flesh, -5), (anger * env([(0, 0), (2.2, 1), (seconds, 0)], seconds), 0))


@shot("king", "king_sever", 2)
def king_sever(rng: Rng, i: int) -> np.ndarray:
    """腕断：筋一下崩开，断口往回抽，断下来那截掉进水里自己卷三下。"""
    tear = mix((squelch(rng, 0.5, 90, 2800), 0), (thump(46, 190, 0.35), 0), (band(noise(rng, 0.05), 800, 7000) * decay(0.05, 0.05), -4))
    spurt = bubbles(rng, 1.2, [(0, 420), (1.2, 20)], 200, 1900) * decay(1.2, 1.2, 0.03)
    thrash = [(splash(rng, 0.5, 0.5), -5.0 - k * 1.5, 0.75 + 0.42 * k) for k in range(3)]
    return mix((tear, 0), (spurt, -5, 0.05), *thrash, (king_roar(rng, i), -1, 0.12))


@shot("king", "king_death", 1)
def king_death(rng: Rng, i: int) -> np.ndarray:
    """
    死：最后一声从高的地方一直塌下来，塌成几下漏气。眼睛一只只灭是没有声的。
    腕松开、头砸进水里另有信号，不在这一条里。
    """
    seconds = 6.4
    fall = voice(rng, seconds, [(0, 70), (0.7, 62), (3, 38), (seconds, 17)], [(0, 1.6), (3, 1.0), (seconds, 0.65)], 1.0, 0.9, 0.9)
    fall *= env([(0, 0), (0.25, 1), (2.6, 0.6), (5, 0.25), (seconds, 0)], seconds)
    air = band(noise(rng, seconds, -3), 100, 1800) * env([(0, 0), (3, 0.3), (4.4, 1), (seconds, 0)], seconds)
    gurgle = bubbles(rng, seconds, [(0, 10), (3, 60), (seconds, 8)], 80, 500)
    return arch(rng, mix((fall, 0), (air, -11), (gurgle, -8)), -6)


@shot("king", "king_last_sucker", 1)
def king_last_sucker(rng: Rng, i: int) -> np.ndarray:
    """过了一会儿，一只吸盘闭了一下。"""
    return mix((bubble(240, 0.09, 1.6), 0), (squelch(rng, 0.14, 300, 1500), -9))
