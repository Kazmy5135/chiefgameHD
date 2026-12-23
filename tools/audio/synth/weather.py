"""雨和晴天的底。对着 DESIGN 第三部分「声音」一列做。"""

from __future__ import annotations

import numpy as np

from .core import (
    Rng, band, bar, body, bubble, bubbles, clock, db, decay, env, jet, mix, moments, noise, pan, plate,
    reverb, room, scatter, sizes, sizzle, slips, squelch, strike, sweep, tap, through, thump, wander,
)
from .registry import looped, shot


def patter(rng: Rng, seconds: float, rate: float, grains: list[np.ndarray], spread: float = 7) -> np.ndarray:
    """许多颗雨点，各落在不同的东西上。"""
    out = np.zeros((2, clock(seconds).size))
    for grain in grains:
        at = moments(rng, seconds, rate / len(grains))
        out += scatter(seconds, at, pan(rng, sizes(rng, at.size, spread)), grain / np.max(np.abs(grain)))
    return out


def on_tin(rng: Rng) -> np.ndarray:
    """雨点敲波纹铁皮：短，闷，有一点叮。"""
    return strike(rng, plate(rng, rng.uniform(320, 900), 34, highest=9000), rng.uniform(0.05, 0.14), 0.35, -1.5)


def on_wood(rng: Rng) -> np.ndarray:
    return strike(rng, plate(rng, rng.uniform(260, 620), 12, highest=4000), rng.uniform(0.02, 0.05), 1.1, -7)


def on_water(rng: Rng) -> np.ndarray:
    return bubble(rng.uniform(900, 4200), rng.uniform(0.008, 0.03), rng.uniform(0.2, 0.8))


# ---- 预警 ----


@shot("weather", "drop_sizzle", 12)
def drop_sizzle(rng: Rng, i: int) -> np.ndarray:
    """第一批雨点落在烫铁上：嗒，滋——。"""
    seconds = rng.uniform(0.25, 0.85)
    hiss = sizzle(rng, seconds, rng.uniform(300, 900))
    hiss *= env([(0, 0.2), (0.02, 1), (seconds * 0.4, 0.35), (seconds, 0)], seconds)
    hit = on_tin(rng) if i % 3 else on_water(rng)
    return mix((hiss, 0), (hit, -3))


@looped("weather", "sizzle_bed", 12)
def sizzle_bed(rng: Rng, seconds: float) -> np.ndarray:
    """越来越密的滋滋声连成的一片。"""
    out = np.zeros((2, clock(seconds).size))
    for _ in range(10):
        length = rng.uniform(0.15, 0.6)
        grain = sizzle(rng, length, 700) * decay(length, length, 0.006)
        at = moments(rng, seconds, 2.4)
        out += scatter(seconds, at, pan(rng, sizes(rng, at.size, 6)), grain)
    return out


@shot("weather", "red_crow_bucket", 2)
def red_crow_bucket(rng: Rng, i: int) -> np.ndarray:
    """第 61 秒，红鸦帮在远处敲一下铁桶。"""
    ring = strike(rng, plate(rng, 233, 30, 2.3, 6000), 1.5, 1.4, -4)
    return reverb(band(ring, 150, 3400), room(rng, 2.6, 2.4, 0.7, True), -5)


# ---- 雨墙、暴雨 ----


@shot("weather", "rain_wall", 2, fade_in=0.4)
def rain_wall(rng: Rng, i: int) -> np.ndarray:
    """雨墙从桥那边扫过来：先是低的一片，越近越亮，到头顶一下子炸开，压下去交给暴雨循环。"""
    seconds = 7.0
    hiss = sweep(noise(rng, seconds, -2, 2), [(0, 220), (2.6, 500), (3.6, 1400), (4.2, 1800), (7, 1200)], [(0, 1.1), (3.6, 2.0), (7, 2.0)])
    hiss *= env([(0, 0.02), (2.2, 0.16), (3.5, 0.75), (3.9, 1), (4.6, 0.6), (7, 0)], seconds)
    roll = band(noise(rng, seconds, -5, 2), 35, 140) * env([(0, 0.05), (3.4, 0.7), (4, 1), (7, 0)], seconds)
    front = patter(rng, 2.6, 900, [on_tin(rng) for _ in range(5)] + [on_wood(rng) for _ in range(3)])
    front *= env([(0, 0), (0.5, 1), (2.6, 0)], 2.6)
    return mix((hiss, 0), (roll, -5), (front, -7, 3.2))


@looped("weather", "rain_far", 15)
def rain_far(rng: Rng, seconds: float) -> np.ndarray:
    """远处的雨，只剩低的一片。"""
    return band(noise(rng, seconds, -4, 2), 90, 900) * wander(rng, seconds, 0.7, 0.75, 1)


@looped("weather", "rain_roar", 22, 1.5)
def rain_roar(rng: Rng, seconds: float) -> np.ndarray:
    """暴雨轰鸣：露天站着听到的。低的压着，中间是砸在水面和木板上的，上面一层烫铁的嘶。"""
    sheet = band(noise(rng, seconds, -2.6, 2), 220, 10000)
    gusts = np.stack([wander(rng, seconds, 0.6, 0.72, 1) for _ in range(2)])
    low = band(noise(rng, seconds, -4, 2), 38, 170) * wander(rng, seconds, 1.1, 0.55, 1)
    near = patter(
        rng, seconds, 1500, [on_water(rng) for _ in range(14)] + [on_wood(rng) for _ in range(6)] + [on_tin(rng) for _ in range(4)]
    )
    steam = band(noise(rng, seconds, -1, 2), 5200, 13000) * wander(rng, seconds, 5, 0.6, 1)
    return mix((sheet * gusts, 0), (low, -4), (near, -3), (steam, -13))


@looped("weather", "rain_sparse", 14)
def rain_sparse(rng: Rng, seconds: float) -> np.ndarray:
    """雨疏：噼啪，一颗颗分得开。"""
    grains = [on_wood(rng) for _ in range(8)] + [on_water(rng) for _ in range(8)] + [on_tin(rng) for _ in range(6)]
    drops = patter(rng, seconds, 110, grains, 8)
    haze = band(noise(rng, seconds, -3, 2), 700, 7000)
    return mix((drops, 0), (haze, -24))


@shot("weather", "cloud_rumble", 3, fade_in=0.3)
def cloud_rumble(rng: Rng, i: int) -> np.ndarray:
    """云里暗红地闷亮一下，跟着的一声闷滚。没有炸雷。"""
    seconds = rng.uniform(4.5, 6)
    roll = band(noise(rng, seconds, -6, 2), 24, 150) * np.abs(wander(rng, seconds, 5, 0.2, 1)) ** 1.5
    return roll * env([(0, 0), (0.7, 1), (seconds * 0.5, 0.45), (seconds, 0)], seconds)


# ---- 屋檐底下 ----


@looped("weather", "roof_tin", 16)
def roof_tin(rng: Rng, seconds: float) -> np.ndarray:
    """头顶的铁皮：密密的一层鼓点，铁皮自己跟着嗡。"""
    grains = [on_tin(rng) for _ in range(16)]
    drops = patter(rng, seconds, 420, grains, 6)
    sheet = body(rng, plate(rng, 118, 34, 2.6, 2600), 0.35, 0.5, -3)
    at = moments(rng, seconds, 260)
    hum = through(scatter(seconds, at, pan(rng, sizes(rng, at.size, 7)), tap(rng, 2.2)), sheet[None, :])
    return mix((drops, 0), (hum[:, : drops.shape[-1]], -3))


@looped("weather", "belly_drum", 18, 1.5)
def belly_drum(rng: Rng, seconds: float) -> np.ndarray:
    """锅炉肚子里：整只铁桶被雨擂着，像在鼓里。"""
    shell = np.concatenate([plate(rng, 41, 24, 1.3, 420), plate(rng, 160, 24, 2.1, 1400)])
    shell.sort()
    at = moments(rng, seconds, 170)
    drum = through(scatter(seconds, at, pan(rng, sizes(rng, at.size, 7), 0.7), tap(rng, 5)), body(rng, shell, 1.5, 1.9, -5)[None, :])
    # 滴在内壁和水洼里的几滴，和整只桶的嗡鸣分得开；小喇叭上全靠它们听出是在桶里
    pings = patter(rng, seconds, 40, [strike(rng, plate(rng, rng.uniform(260, 520), 26, highest=5200), 0.6, 0.7, -2) for _ in range(9)])
    air = band(noise(rng, seconds, -5, 2), 45, 260) * wander(rng, seconds, 0.8, 0.6, 1)
    return mix((drum[:, : air.shape[-1]], 0), (air, -6), (pings, -3))


@looped("weather", "eaves_curtain", 12)
def eaves_curtain(rng: Rng, seconds: float) -> np.ndarray:
    """檐口的水帘，一直往下哗。放在檐边，单声道。"""
    fall = band(noise(rng, seconds, -2), 500, 8000) * wander(rng, seconds, 9, 0.7, 1)
    return mix((fall, 0), (bubbles(rng, seconds, 420, 350, 3200), -2))


# ---- 收雨、退水 ----


@shot("weather", "eaves_drip", 12)
def eaves_drip(rng: Rng, i: int) -> np.ndarray:
    """檐口一滴：有的落水洼，有的落木板，有的落铁。"""
    if i % 3 == 0:
        return mix((bubble(rng.uniform(700, 1900), 0.05, 0.9), 0), (tap(rng, 0.6), -14), (bubble(rng.uniform(1800, 3200), 0.02), -9, 0.045))
    if i % 3 == 1:
        return mix((on_wood(rng), 0), (bubble(rng.uniform(1200, 2600), 0.018), -8, 0.006))
    return mix((on_tin(rng), 0), (sizzle(rng, 0.18) * decay(0.18, 0.18), -16))


@looped("weather", "drip_bed", 17)
def drip_bed(rng: Rng, seconds: float) -> np.ndarray:
    """雨刚停，四面八方都在滴。"""
    plinks = [bubble(rng.uniform(700, 2600), rng.uniform(0.02, 0.06), rng.uniform(0.4, 1)) for _ in range(12)]
    taps = [on_wood(rng) for _ in range(5)] + [on_tin(rng) for _ in range(5)]
    dry = patter(rng, seconds, 13, plinks + taps, 7)
    return reverb(dry, room(rng, 0.7, 0.6, 0.25, True), -11)[:, : dry.shape[-1]]


@shot("weather", "tin_cool", 10)
def tin_cool(rng: Rng, i: int) -> np.ndarray:
    """铁皮冷缩：叮，有时连着两下。"""
    ring = strike(rng, bar(rng, rng.uniform(900, 2300), 5), rng.uniform(0.35, 0.9), 0.25, -4)
    tick = strike(rng, plate(rng, 520, 18), 0.09, 0.3)
    layers = [(ring, 0.0), (tick, -4.0)]
    if i % 3 == 2:
        layers.append((ring * 0.6, -5.0, rng.uniform(0.09, 0.22)))
    return mix(*layers)


@shot("weather", "drain_gurgle", 1)
def drain_gurgle(rng: Rng, i: int) -> np.ndarray:
    """广场地漏：咕噜咕噜越来越急，最后一口倒吸气。"""
    seconds = 9.0
    lumps = bubbles(rng, seconds, [(0, 14), (5, 30), (7.4, 60), (7.8, 0), (9, 0)], 90, 520)
    throat = body(rng, np.array([118.0, 236, 390, 610, 940]), 0.16, 0.25, -3)
    gurgle = through(lumps, throat)[: lumps.size]
    suck = sweep(noise(rng, seconds, -1), [(0, 300), (7.3, 340), (8.5, 1500), (9, 700)], 0.45)
    suck *= env([(0, 0), (6.9, 0), (8.2, 1), (8.6, 0.5), (9, 0)], seconds)
    return mix((gurgle * env([(0, 0.3), (4, 0.7), (7.6, 1), (8, 0), (9, 0)], seconds), 0), (suck, -3))


# ---- 晴天的底 ----


@looped("weather", "marsh_air", 26, 2)
def marsh_air(rng: Rng, seconds: float) -> np.ndarray:
    """沼泽一直在煨着：很低的一片，零星小泡。风停以后剩下的就是它。"""
    simmer = band(noise(rng, seconds, -3.5, 2), 70, 900) * wander(rng, seconds, 0.4, 0.7, 1)
    pops = bubbles(rng, seconds, 7, 150, 900, stereo=True)
    return mix((simmer, 0), (pops, -8))


@looped("weather", "wind", 28, 3)
def wind(rng: Rng, seconds: float) -> np.ndarray:
    """风从管子和铁皮中间过：一片宽的，两道会走调的窄的。"""
    k = int(seconds) + 2
    at = np.linspace(0, seconds, k)
    path = lambda low, high: list(zip(at, np.exp(rng.uniform(np.log(low), np.log(high), k))))
    wide = sweep(noise(rng, seconds, -2, 2), path(190, 460), 0.9) * wander(rng, seconds, 0.5, 0.35, 1)
    pipe = sweep(noise(rng, seconds, 0, 2), path(420, 640), 0.07) * wander(rng, seconds, 0.45, 0, 1) ** 2
    gap = sweep(noise(rng, seconds, 0, 2), path(900, 1500), 0.1) * wander(rng, seconds, 0.6, 0, 1) ** 3
    return mix((wide, 0), (pipe, -12), (gap, -19))


@shot("weather", "tin_flap", 6, fade_in=0.004)
def tin_flap(rng: Rng, i: int) -> np.ndarray:
    """风掀一下铁皮：吱，哐当。"""
    sheet = body(rng, plate(rng, rng.uniform(95, 150), 44, 2.4, 5000), 0.5, 0.8, -4)
    creak = through(slips(rng, 0.5, [(0, 70), (0.5, 30)]), sheet)
    clap = through(tap(rng, 3), sheet)
    return mix((creak * decay(creak.size / 48000, 1.2, 0.1), -9), (clap, 0, 0.42), (clap, -9, 0.42 + rng.uniform(0.12, 0.3)))


@shot("weather", "boiler_thump", 4)
def boiler_thump(rng: Rng, i: int) -> np.ndarray:
    """远处锅炉：咚、咚。隔着雾，只有低的过得来。"""
    shell = body(rng, plate(rng, 52, 20, 1.4, 700), 1.1, 1.6, -7)
    one = mix((thump(46, 92, 0.5), 0), (through(tap(rng, 9), shell), -4))
    pair = mix((one, 0), (one, -4, rng.uniform(0.62, 0.72)))
    return reverb(band(pair, None, 620), room(rng, 2.8, 2.6, 0.5), -7)


@shot("weather", "mud_bubble", 12)
def mud_bubble(rng: Rng, i: int) -> np.ndarray:
    """泥泡鼓起来，破：啵。大的后面跟一串小的。"""
    big = rng.uniform(0, 1)
    low = 230 - 120 * big
    pop = bubble(low, 0.07 + 0.09 * big, rng.uniform(1.0, 1.8))
    lip = squelch(rng, 0.09 + 0.08 * big, 160, 1400)
    layers = [(pop, 0.0), (lip, -11.0, 0.02)]
    for _ in range(int(3 * big + rng.uniform(0, 2))):
        layers.append((bubble(rng.uniform(300, 800), 0.03, 0.9), -12.0, rng.uniform(0.1, 0.4)))
    return mix(*layers)


@looped("weather", "steam_leak", 11)
def steam_leak(rng: Rng, seconds: float) -> np.ndarray:
    """法兰漏汽：嘶嘶，一口长一口短。"""
    return jet(rng, seconds, 4300, 0.7) * (0.25 + 0.75 * wander(rng, seconds, 1.3, 0, 1) ** 1.4)


# ---- 空间：给运行时的混响用 ----


@shot("weather", "space_open", 1)
def space_open(rng: Rng, i: int) -> np.ndarray:
    """露天：水面、锅炉和石桥之间弹几下，散得慢。"""
    tail = room(rng, 2.4, 2.0, 0.6, True)
    slaps = np.zeros_like(tail)
    for at in rng.uniform(0.05, 0.42, 7):
        slaps[rng.integers(0, 2), int(at * 48000)] = db(-6 - 22 * at)
    return mix((tail * env([(0, 0), (0.05, 1), (2.4, 0.4)], 2.4), -7), (band(slaps, 120, 3200), 0))


@shot("weather", "space_drum", 1)
def space_drum(rng: Rng, i: int) -> np.ndarray:
    """锅炉肚子里：短，响，带铁桶自己的几个音。"""
    ring = body(rng, plate(rng, 96, 40, 1.5, 3000), 1.5, 1.7, -3)
    tail = room(rng, 1.7, 1.6, 0.5, True)
    return mix((tail, 0), (np.stack([ring, np.roll(ring, 190)]), -6))
