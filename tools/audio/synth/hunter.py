"""人：脚步、铁锤、铁钩和链子、翻滚、挨打、割肉、扛肉。巴尔托又高又重，一身铁家伙。"""

from __future__ import annotations

import numpy as np

from .core import (
    Rng, band, bar, body, bubbles, clinks, clock, decay, env, growl, leather, mix, moments, noise, plate, reverb,
    room, scatter, sizes, sizzle, slips, splash, squelch, strike, sweep, tap, through, thump, wander, whoosh,
)
from .registry import looped, shot


# ---- 脚步 ----


@shot("hunter", "step_wood", 10)
def step_wood(rng: Rng, i: int) -> np.ndarray:
    """钉靴踩湿木板：脚跟咚，脚掌跟上，板子底下是空的。"""
    plank = body(rng, plate(rng, rng.uniform(105, 150), 30, 3, 4200), 0.15, 0.22, -2.5, 0.35)
    heel = through(tap(rng, 1.3), plank)
    toe = through(tap(rng, 2.0), plank)
    gap = rng.uniform(0.07, 0.1)
    wet = squelch(rng, 0.07, 900, 4200)
    layers = [(heel, 0.0), (toe, -7.0, gap), (thump(70, 120, 0.12), -7.0), (wet, -17.0, gap)]
    if i % 4 == 0:
        creak = through(slips(rng, 0.25, [(0, 55), (0.25, 110)]), plank) * 1.0
        layers.append((creak * decay(creak.size / 48000, 0.5, 0.06), -19.0, 0.05))
    return mix(*layers)


@shot("hunter", "step_iron", 10)
def step_iron(rng: Rng, i: int) -> np.ndarray:
    """钉靴踩铁板：当的一下，马上被湿气闷住。"""
    deck = body(rng, plate(rng, rng.uniform(140, 210), 60, 1.8, 9000), 0.32, 0.45, -1.5, 0.4)
    nail = strike(rng, bar(rng, rng.uniform(1900, 2900), 4), 0.07, 0.25)
    gap = rng.uniform(0.07, 0.1)
    return mix((through(tap(rng, 0.8), deck), 0), (through(tap(rng, 1.4), deck), -8, gap), (thump(62, 110, 0.12), -5), (nail, -12))


@shot("hunter", "step_stone", 8)
def step_stone(rng: Rng, i: int) -> np.ndarray:
    """石滩：硬，短，带碎石子。"""
    knock = strike(rng, plate(rng, 420, 24, highest=7000), 0.04, 0.6, -2)
    grit = scatter(0.2, at := moments(rng, 0.2, [(0, 260), (0.2, 20)]), sizes(rng, at.size), band(noise(rng, 0.003), 1500, None))
    return mix((thump(75, 130, 0.09), 0), (knock, -1), (grit, -13), (grit * 0.7, -15, 0.08))


@shot("hunter", "step_water", 10)
def step_water(rng: Rng, i: int) -> np.ndarray:
    """蹚水：踩进去一下，拔出来带一串。"""
    into = splash(rng, rng.uniform(0.4, 0.55), 0.3)
    out = bubbles(rng, 0.35, [(0, 160), (0.35, 20)], 500, 2800) * decay(0.35, 0.4, 0.05)
    return mix((into, 0), (out, -10, 0.16))


@shot("hunter", "load_creak", 6)
def load_creak(rng: Rng, i: int) -> np.ndarray:
    """扛着主触腕走，每一步肉往下坠一下，肩带吱一声。"""
    meat = squelch(rng, 0.22, 110, 900)
    strap = through(slips(rng, 0.28, [(0, 90), (0.28, 160)]), body(rng, plate(rng, 340, 10, highest=2600), 0.05, 0.08))
    return mix((meat, 0), (strap, -10, 0.03), (thump(55, 80, 0.16), -4))


# ---- 铁锤 ----


@shot("hunter", "hammer_swing", 6)
def hammer_swing(rng: Rng, i: int) -> np.ndarray:
    """抡锤：低的一道风，锤头上的铁环响一下。"""
    seconds = rng.uniform(0.36, 0.44)
    return mix((whoosh(rng, seconds, 170, 780, 0.55), 0), (clinks(rng, 0.2, 14), -22, 0.02), (leather(rng, 0.3), -17))


@shot("hunter", "hammer_charge", 2, fade_in=0.02)
def hammer_charge(rng: Rng, i: int) -> np.ndarray:
    """按住蓄力：皮带勒紧，铁柄吱吱地弯，一口气吸住。"""
    seconds = 1.1
    grip = through(slips(rng, seconds, [(0, 24), (seconds, 95)]), body(rng, plate(rng, 260, 14, highest=2400), 0.09, 0.14))[: clock(seconds).size]
    breath = sweep(noise(rng, seconds, -1), [(0, 700), (seconds, 1500)], 0.5)
    rise = env([(0, 0.1), (0.8, 1), (seconds, 0.3)], seconds)
    return mix((grip * rise, 0), (breath * rise, -9))


@shot("hunter", "hammer_heavy_swing", 4)
def hammer_heavy_swing(rng: Rng, i: int) -> np.ndarray:
    return mix((whoosh(rng, 0.62, 110, 620, 0.62), 0), (leather(rng, 0.4), -16), (whoosh(rng, 0.5, 60, 210, 0.7), -2))


@shot("hunter", "hit_iron", 8)
def hit_iron(rng: Rng, i: int) -> np.ndarray:
    """锤砸在铁壳上：当——，壳里有肉垫着，响不长。带一把碎锈。"""
    lowest = rng.uniform(105, 165)
    shell = body(rng, plate(rng, lowest, 60, 1.5, 9500), rng.uniform(0.7, 1.0), 1.2, -1.5, 0.45)
    # 锤头碰到的那一圈铁皮自己的音，当得出声全靠它
    rim = body(rng, plate(rng, lowest * rng.uniform(4.2, 5.6), 40, 2.4, 10000), 0.55, 0.7, -1.5, 0.4)
    rust = scatter(0.4, at := moments(rng, 0.4, [(0, 300), (0.4, 10)]), sizes(rng, at.size), strike(rng, bar(rng, 3100, 3), 0.03, 0.15))
    crack = band(noise(rng, 0.012), 900, None) * decay(0.012, 0.012)
    return mix((through(tap(rng, 0.7), shell), 0), (through(tap(rng, 0.35), rim), -1), (thump(58, 190, 0.24), -1), (crack, -3), (rust, -20, 0.03))


@shot("hunter", "hit_keratin", 8)
def hit_keratin(rng: Rng, i: int) -> np.ndarray:
    """砸在角质甲上：咔，厚指甲裂开，底下是闷的。"""
    horn = body(rng, plate(rng, rng.uniform(270, 390), 26, 2.2, 8000), 0.075, 0.13, 0)
    crack = through(tap(rng, 0.4), horn)
    splinter = scatter(0.2, at := moments(rng, 0.2, [(0, 240), (0.2, 15)]), sizes(rng, at.size), through(tap(rng, 0.3), horn))
    return mix((crack, 0), (thump(64, 200, 0.2), -1), (splinter, -8, 0.012), (squelch(rng, 0.14, 200, 1500), -10, 0.01))


@shot("hunter", "hit_flesh", 8)
def hit_flesh(rng: Rng, i: int) -> np.ndarray:
    """砸进肉里：噗，水从里头挤出来。"""
    slap = band(noise(rng, 0.03, -1), 250, 5200) * decay(0.03, 0.03)
    meat = squelch(rng, rng.uniform(0.24, 0.34), 130, 1700)
    return mix((thump(50, 170, 0.26), 0), (slap, -1), (meat, 0, 0.006))


@shot("hunter", "hit_ground", 5)
def hit_ground(rng: Rng, i: int) -> np.ndarray:
    """砸空，落在台面上：木头和铁一起跳。"""
    plank = body(rng, plate(rng, 88, 40, 2.8, 5200), 0.2, 0.32, -2.5, 0.35)
    ring = strike(rng, plate(rng, 260, 50, highest=9000), 0.35, 0.4, -1)
    return mix((through(tap(rng, 1.4), plank), 0), (thump(48, 130, 0.28), -1), (ring, -5))


@shot("hunter", "hammer_slam", 4)
def hammer_slam(rng: Rng, i: int) -> np.ndarray:
    """蓄满力砸下去：在材质声下面垫的一层重量。"""
    dust = sweep(noise(rng, 0.7, -3), [(0, 900), (0.7, 200)], 1.0) * decay(0.7, 0.7, 0.01)
    return mix((thump(36, 170, 0.6, 0.05), 0), (dust, -7), (strike(rng, plate(rng, 70, 24, 1.6, 1800), 0.5, 4, -5), -6))


# ---- 铁钩和链子 ----


@shot("hunter", "hook_throw", 4)
def hook_throw(rng: Rng, i: int) -> np.ndarray:
    """甩钩出手：呼的一下，链子跟着哗地抽出去。"""
    run = clinks(rng, 0.5, [(0, 30), (0.1, 150), (0.5, 60)]) * env([(0, 0.1), (0.1, 1), (0.5, 0.2)], 0.5)
    return mix((whoosh(rng, 0.3, 300, 1500, 0.35), 0), (run, -5, 0.05))


@looped("hunter", "chain_run", 2.4, 0.4)
def chain_run(rng: Rng, seconds: float) -> np.ndarray:
    """链子一直在往外跑，或往回收。"""
    drag = band(noise(rng, seconds, -1), 500, 3200) * wander(rng, seconds, 38, 0.2, 1)
    return mix((clinks(rng, seconds, 95), 0), (drag, -13))


@shot("hunter", "hook_bite_iron", 4)
def hook_bite_iron(rng: Rng, i: int) -> np.ndarray:
    """钩尖咬进铁皮：铛，吱地一刮，链子绷直。"""
    shell = body(rng, plate(rng, 310, 40, highest=9000), 0.45, 0.6, -2)
    scrape = through(slips(rng, 0.18, [(0, 900), (0.18, 300)]), shell) * 1.0
    return mix((through(tap(rng, 0.4), shell), 0), (scrape, -9, 0.02), (thump(80, 220, 0.12), -4), (clinks(rng, 0.35, 40), -10, 0.04))


@shot("hunter", "hook_bite_flesh", 4)
def hook_bite_flesh(rng: Rng, i: int) -> np.ndarray:
    """钩尖扎进肉里：噗嗤，往里一沉。"""
    stab = band(noise(rng, 0.02), 1200, 8000) * decay(0.02, 0.02)
    return mix((squelch(rng, 0.3, 160, 2600), 0), (thump(75, 210, 0.13), 0), (stab, -7), (clinks(rng, 0.35, 40), -9, 0.04))


@shot("hunter", "hook_miss", 3)
def hook_miss(rng: Rng, i: int) -> np.ndarray:
    """没钩着，钩子磕在地上，链子落一堆。"""
    hook = strike(rng, bar(rng, rng.uniform(620, 800), 5), 0.35, 0.4)
    heap = clinks(rng, 0.7, [(0, 90), (0.7, 5)], 1400, 3400)
    return mix((hook, 0), (hook * 0.6, -6, 0.11), (heap * decay(heap.size / 48000, 0.8), -4, 0.06))


@shot("hunter", "chain_taut", 4)
def chain_taut(rng: Rng, i: int) -> np.ndarray:
    """链子绷住使劲：铮，铁环一节节吃上力，嘎——。"""
    link = body(rng, plate(rng, 380, 26, 2, 6000), 0.22, 0.3, -3)
    groan = through(slips(rng, 0.8, [(0, 28), (0.35, 60), (0.8, 22)]), link)[: clock(0.8).size]
    snap = mix((strike(rng, bar(rng, 1250, 5), 0.3, 0.3), 0), (thump(70, 160, 0.16), -3))
    return mix((snap, 0), (groan * env([(0, 0.4), (0.3, 1), (0.8, 0)], 0.8), -5, 0.05))


@shot("hunter", "chain_return", 3)
def chain_return(rng: Rng, i: int) -> np.ndarray:
    """收链：哗啦啦一路拉回来，最后咔地扣上。"""
    pull = clinks(rng, 0.7, [(0, 60), (0.55, 170), (0.7, 60)]) * env([(0, 0.1), (0.5, 1), (0.7, 0.3)], 0.7)
    lock = mix((strike(rng, plate(rng, 520, 24), 0.14, 0.5), 0), (thump(95, 180, 0.08), -5))
    return mix((pull, -3), (lock, 0, 0.68))


@shot("hunter", "cable_wrap", 4)
def cable_wrap(rng: Rng, i: int) -> np.ndarray:
    """钢缆绕铁底座一圈：粗铁蹭粗铁，越勒越紧。"""
    base = body(rng, plate(rng, 98, 40, 1.4, 4000), 0.4, 0.55, -4)
    seconds = 1.3
    rub = through(slips(rng, seconds, [(0, 34), (0.9, 85), (seconds, 40)]), base)[: clock(seconds).size]
    rasp = band(noise(rng, seconds, -1), 700, 4200) * np.abs(wander(rng, seconds, 26, -1, 1))
    return mix((rub * env([(0, 0), (0.7, 1), (seconds, 0)], seconds), 0), (rasp * env([(0, 0), (0.6, 1), (seconds, 0)], seconds), -12), (clinks(rng, seconds, 22), -12))


@shot("hunter", "valve_turn", 4)
def valve_turn(rng: Rng, i: int) -> np.ndarray:
    """拧阀：锈住的螺纹吱——地松一格。"""
    wheel = body(rng, plate(rng, 230, 30, 1.6, 6500), 0.35, 0.5, -2)
    seconds = 0.75
    squeal = through(slips(rng, seconds, [(0, 45), (0.3, 210), (seconds, 70)], 0.15), wheel)[: clock(seconds).size]
    return mix((squeal * env([(0, 0.2), (0.3, 1), (seconds, 0)], seconds), 0), (strike(rng, plate(rng, 180, 24), 0.25, 1.5), -4, 0.62))


# ---- 身体 ----


@shot("hunter", "roll", 5)
def roll(rng: Rng, i: int) -> np.ndarray:
    """翻滚：肩膀、背、靴子挨个着地，铁家伙跟着哗一下。"""
    plank = body(rng, plate(rng, 98, 14, 3, 1800), 0.12, 0.2, -7)
    knock = through(tap(rng, 5), plank)
    return mix((leather(rng, 0.55), -8), (knock, 0, 0.09), (knock, -5, 0.24), (knock, -3, 0.41), (thump(58, 100, 0.14), -4, 0.1), (clinks(rng, 0.4, 32), -14, 0.08))


@shot("hunter", "hurt", 6)
def hurt(rng: Rng, i: int) -> np.ndarray:
    """挨打：肉和皮甲吃住一下，胸口的气被撞出来。"""
    blow = mix((thump(52, 190, 0.24), 0), (band(noise(rng, 0.03, -1), 300, 4200) * decay(0.03, 0.03), -6))
    pitch = rng.uniform(88, 108)
    seconds = rng.uniform(0.26, 0.36)
    formants = [(rng.uniform(430, 560), 0.22, 0), (rng.uniform(980, 1200), 0.16, -8), (2500, 0.2, -20)]
    grunt = growl(rng, seconds, [(0, pitch * 1.25), (0.05, pitch), (seconds, pitch * 0.7)], formants, 0.35, 0.9)
    grunt *= env([(0, 0), (0.03, 1), (seconds * 0.5, 0.4), (seconds, 0)], seconds)
    return mix((blow, 0), (grunt, -7, 0.03), (leather(rng, 0.25), -14))


@shot("hunter", "scald", 5)
def scald(rng: Rng, i: int) -> np.ndarray:
    """沸水落在身上：滋——，衣服里冒汽。"""
    seconds = rng.uniform(0.5, 0.75)
    return mix((sizzle(rng, seconds, 1200) * decay(seconds, seconds, 0.01), 0), (splash(rng, 0.2, 0.05), -9))


@shot("hunter", "downed", 2)
def downed(rng: Rng, i: int) -> np.ndarray:
    """倒地：膝盖，铁锤脱手，整个人趴下，最后一口气。"""
    plank = body(rng, plate(rng, 74, 18, 2.8, 2200), 0.24, 0.36, -6)
    fall = mix((through(tap(rng, 7), plank), 0), (thump(40, 110, 0.35), 0))
    hammer = strike(rng, plate(rng, 190, 46, 1.7, 8000), 0.9, 0.8)
    seconds = 1.3
    breath = growl(rng, seconds, [(0, 92), (seconds, 58)], [(480, 0.25, 0), (1050, 0.2, -9)], 0.6, 1.8)
    breath *= env([(0, 0), (0.15, 1), (0.6, 0.35), (seconds, 0)], seconds)
    return mix((fall, -5), (fall, 0, 0.55), (hammer, -5, 0.38), (hammer, -14, 0.6), (clinks(rng, 0.7, 30), -13, 0.45), (breath, -12, 0.8))


@shot("hunter", "land", 3)
def land(rng: Rng, i: int) -> np.ndarray:
    plank = body(rng, plate(rng, 92, 14, 3, 2000), 0.16, 0.24, -6)
    return mix((through(tap(rng, 5), plank), 0), (thump(50, 110, 0.18), -1), (clinks(rng, 0.25, 34), -14))


# ---- 割肉、扛货 ----


@shot("hunter", "cut", 6)
def cut(rng: Rng, i: int) -> np.ndarray:
    """割一刀：刀刃拖过筋，湿的，厚的。"""
    seconds = rng.uniform(0.42, 0.6)
    drag = sweep(noise(rng, seconds, -1), [(0, 900), (seconds * 0.7, 2600), (seconds, 1500)], 0.5)
    drag *= np.abs(wander(rng, seconds, 62, -1, 1)) * env([(0, 0), (seconds * 0.4, 1), (seconds, 0)], seconds)
    blade = strike(rng, bar(rng, rng.uniform(2300, 3000), 4), 0.3, 0.15) * 1.0
    return mix((squelch(rng, seconds, 170, 2300), 0), (drag, -4), (blade, -21))


@shot("hunter", "cut_through", 3)
def cut_through(rng: Rng, i: int) -> np.ndarray:
    """最后一刀割断，一大块落地：啪嗒。"""
    drop = mix((thump(44, 130, 0.3), 0), (squelch(rng, 0.4, 110, 1500), -2), (splash(rng, 0.4, 0.5), -9))
    return mix((cut(rng, i), -3), (drop, 0, 0.45))


@shot("hunter", "lift", 3)
def lift(rng: Rng, i: int) -> np.ndarray:
    """扛上肩：肉从地上揭起来，一声使劲，压到肩上。"""
    seconds = 0.6
    effort = growl(rng, seconds, [(0, 82), (0.35, 104), (seconds, 80)], [(420, 0.22, 0), (900, 0.18, -9)], 0.4, 0.8)
    effort *= env([(0, 0), (0.12, 1), (0.42, 0.6), (seconds, 0)], seconds)
    peel = squelch(rng, 0.5, 120, 1800) * env([(0, 0.2), (0.35, 1), (0.5, 0.1)], 0.5)
    seat = mix((thump(46, 100, 0.24), 0), (squelch(rng, 0.2, 110, 800), -5))
    return mix((peel, 0), (effort, -9, 0.1), (seat, -1, 0.62), (leather(rng, 0.35), -13, 0.5))


@shot("hunter", "put_down", 3)
def put_down(rng: Rng, i: int) -> np.ndarray:
    """放下：几十斤肉拍在板子上，弹半下。"""
    plank = body(rng, plate(rng, 82, 16, 3, 2000), 0.22, 0.3, -6)
    slab = mix((thump(42, 120, 0.34), 0), (through(tap(rng, 8), plank), -2), (squelch(rng, 0.34, 100, 1400), -3))
    return mix((slab, 0), (slab, -13, 0.17))


@shot("hunter", "pick_up", 3)
def pick_up(rng: Rng, i: int) -> np.ndarray:
    """小件肉塞进箱：湿的一把，箱盖扣上。"""
    lid = mix((strike(rng, plate(rng, 340, 26, 2, 5000), 0.16, 0.9), 0), (thump(90, 160, 0.09), -3))
    return mix((squelch(rng, 0.2, 220, 2400), -2), (lid, -3, 0.24))


# ---- 门、灯、账本 ----


@shot("hunter", "gate_open", 1)
def gate_open(rng: Rng, i: int) -> np.ndarray:
    """推门进去：铁闩拔开，闸门锈轴一路吱嘎，撞到头，外面的空气进来。"""
    gate = body(rng, plate(rng, 72, 90, 1.6, 7500), 1.0, 1.4, -1.5, 0.4)
    bolt = mix((strike(rng, plate(rng, 210, 40), 0.4, 0.8), 0), (thump(70, 170, 0.18), -3))
    seconds = 2.4
    hinge = through(slips(rng, seconds, [(0, 14), (0.6, 46), (1.6, 30), (seconds, 9)], 0.5), gate)[: clock(seconds).size]
    hinge *= env([(0, 0.2), (0.7, 1), (1.7, 0.6), (seconds, 0.1)], seconds)
    stop = mix((through(tap(rng, 4), gate), 0), (thump(38, 110, 0.5), -1))
    dry = mix((bolt, -3), (hinge, -4, 0.45), (stop, 0, 2.75))
    return reverb(dry, room(rng, 2.2, 2.0, 0.5, True), -9)


@shot("hunter", "ledger_stamp", 3)
def ledger_stamp(rng: Rng, i: int) -> np.ndarray:
    """老莫在账本上按一行：木章落在厚纸上。"""
    desk = body(rng, plate(rng, 150, 14, 2.4, 2200), 0.1, 0.16, -6)
    paper = band(noise(rng, 0.06), 1200, 6000) * decay(0.06, 0.05)
    return mix((through(tap(rng, 3.5), desk), 0), (thump(82, 140, 0.1), -3), (paper, -13))


@shot("hunter", "coins", 3)
def coins(rng: Rng, i: int) -> np.ndarray:
    """几枚铜板拍在桌上，转两圈停住。"""
    layers = []
    for at in np.cumsum(rng.uniform(0.03, 0.12, 6)):
        coin = strike(rng, bar(rng, rng.uniform(2300, 3400), 4), rng.uniform(0.2, 0.45), 0.15)
        layers.append((coin, float(rng.uniform(-9, 0)), float(at)))
    return mix(*layers, (strike(rng, plate(rng, 160, 12, 2.4, 2000), 0.09, 2.5, -6), -3, 0.02))


@shot("hunter", "ui_tick", 3)
def ui_tick(rng: Rng, i: int) -> np.ndarray:
    """菜单上移动：指节碰一下铁牌。"""
    return mix((strike(rng, plate(rng, 480, 16, highest=5000), 0.07, 0.8, -5), 0), (thump(120, 200, 0.05), -6))


# ---- 后补的几样 ----


@shot("hunter", "hit_stone", 5)
def hit_stone(rng: Rng, i: int) -> np.ndarray:
    """锤砸石头：硬的一声，石渣往下掉。"""
    knock = strike(rng, plate(rng, 310, 36, 1.9, 9000), 0.07, 0.35, 0)
    grit = scatter(0.6, at := moments(rng, 0.6, [(0, 300), (0.6, 12)]), sizes(rng, at.size), band(noise(rng, 0.003), 1200, None))
    return mix((knock, 0), (thump(52, 150, 0.2), 0), (grit, -9, 0.02))


@shot("hunter", "hit_mud", 5)
def hit_mud(rng: Rng, i: int) -> np.ndarray:
    """砸进泥水里：闷，溅一片。"""
    return mix((thump(44, 150, 0.3), 0), (splash(rng, 0.7, 0.55), 0), (squelch(rng, 0.35, 100, 1100), -5, 0.03))


@shot("hunter", "weak_spot", 4)
def weak_spot(rng: Rng, i: int) -> np.ndarray:
    """打中软的地方：里面的水囊跟着破一下，低的一沉。"""
    burst = squelch(rng, 0.45, 90, 3200)
    return mix((thump(34, 120, 0.42, 0.05), 0), (burst, 0, 0.01), (splash(rng, 0.4, 0.4), -8, 0.03))


@shot("hunter", "fall_in", 2)
def fall_in(rng: Rng, i: int) -> np.ndarray:
    """整个人掉进沸水：砸开水面，往下沉，咕噜。"""
    under = bubbles(rng, 1.5, [(0, 20), (0.3, 110), (1.5, 10)], 130, 900) * env([(0, 0), (0.25, 1), (1.5, 0)], 1.5)
    return mix((splash(rng, 1.2, 0.95), 0), (under, -3, 0.12), (sizzle(rng, 0.9) * decay(0.9, 0.9, 0.05), -12, 0.05))


@shot("hunter", "respawn", 1, fade_in=0.02)
def respawn(rng: Rng, i: int) -> np.ndarray:
    """在屋檐下醒过来：呛一口气，爬起来，皮带响一下。"""
    gasp = sweep(noise(rng, 0.7, -1), [(0, 500), (0.45, 1900), (0.7, 900)], 0.5) * env([(0, 0), (0.4, 1), (0.7, 0)], 0.7)
    return mix((gasp, 0), (leather(rng, 0.7), -4, 0.7), (clinks(rng, 0.6, 26), -10, 0.8), (step_wood(rng, 1), -3, 1.25))


@shot("hunter", "spoil", 3)
def spoil(rng: Rng, i: int) -> np.ndarray:
    """肩上的肉被雨烫熟一层：滋啦。"""
    seconds = rng.uniform(0.8, 1.0)
    fry = sizzle(rng, seconds, 1600) * env([(0, 0), (0.05, 1), (seconds, 0)], seconds)
    return mix((fry, 0), (bubbles(rng, seconds, 70, 200, 1200), -6))
