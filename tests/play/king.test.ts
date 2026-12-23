import { describe, expect, it } from 'vitest';
import { FIXED_STEP } from '../../src/engine/core/clock.ts';
import { planar, yawTo } from '../../src/play/math.ts';
import { Pilot } from '../../src/play/pilot.ts';
import { PlayBench } from '../../tools/play/bench.ts';

describe('打旧王', () => {
  it('人还在门棚，它就还睡着', () => {
    const play = new PlayBench({ creatures: (name) => name === 'sovereign' });
    play.start();
    play.run(5);
    expect(play.events('boss')).toEqual([]);
    expect(play.state.boss).toBeUndefined();
  });

  it('被抓起来甩出去，落地后两秒内不再挨打', () => {
    const play = new PlayBench({ creatures: (name) => name === 'sovereign' });
    play.start();
    play.teleport(-20, -57);
    const { wounds } = play.session.control['parts'];
    // 被打飞了就放回它跟前，直到它来抓
    const stay = (): void => {
      wounds.health = Math.max(wounds.health, 100);
      const { boss } = play.session.foes;
      const [x, , z] = boss?.position ?? [-20, 0, -57];
      const [atX, , atZ] = play.state.hunter.position;
      if (play.state.boss && !play.state.hunter.isHeld && Math.hypot(atX - x, atZ - z) > 4)
        play.teleport(x, z + 3);
    };
    const isThrown = play.run(120, () => play.events('hurt').at(-1)?.kind === 'throw', stay);
    expect(isThrown).toBe(true);
    expect(play.run(3, () => play.state.hunter.locomotion.isGrounded)).toBe(true);
    const before = wounds.health;
    play.run(1.5);
    expect(wounds.isInvulnerable).toBe(true);
    expect(wounds.health).toBe(before);
  });

  it('倒够三次，不等残血它也手下留情', () => {
    const play = new PlayBench({ creatures: (name) => name === 'sovereign' });
    play.start();
    play.teleport(-20, -54);
    play.run(5);
    const boss = play.session.foes.boss!;
    const told: string[] = [];
    const signal = boss.signal.bind(boss);
    boss.signal = (name) => (told.push(name), signal(name));
    play.run(1);
    expect(told).not.toContain('mercy');
    play.session['current'].director.deaths = 3;
    play.run(1);
    expect(told).toContain('mercy');
  });

  it('断两条腕、钩住绕缆拽下来、躲在干地里砸神经冠，割下主触腕扛走', () => {
    const play = new PlayBench({ creatures: (name) => name === 'sovereign' });
    play.start();
    play.teleport(-20, -54);
    const pilot = new Pilot(play.session);
    /** 每次拽下来，血最少打到剩几成。 */
    const lowest: number[] = [];
    /** 它头一次爬回去挂好那一刻该干什么；之后干等了几秒才下雨。 */
    let goalAfterClimb: string | undefined;
    let dry = 0;
    let hasRained = false;
    /** 镜头离开人去看它时，它在哪几个阶段。 */
    const watched = new Set<string | undefined>();
    // 只看打得通打不通，不让倒地打断
    const keepPlaying = (): void => {
      play.session.control['parts'].wounds.health = 150;
      pilot.update(FIXED_STEP);
      const falls = play.events('boss').filter(({ phase }) => phase === 'down').length;
      const { boss } = play.state;
      if (falls > 0 && boss) lowest[falls - 1] = boss.health / boss.healthMax;
      if (play.events('line').some(({ id }) => id === 'king_back')) {
        goalAfterClimb ??= play.state.objective;
        if (play.state.sky.stage !== 'rain' && !hasRained) dry += FIXED_STEP;
        else if (dry > 0) hasRained = true;
      }
      if (play.session.view) watched.add(play.state.boss?.stage);
    };
    // 够等两轮雨：头一轮没打死，要等下一轮才淋得软
    const isCarrying = play.run(330, () => play.state.hunter.carrying !== undefined, keepPlaying);
    // 一出场就睡着的也要说一声，声音靠它放低喘
    expect(play.events('creature')[0]).toMatchObject({ event: 'state', name: 'asleep' });
    const phases = play.events('boss').map(({ phase }) => phase);
    expect(isCarrying, phases.join('、')).toBe(true);
    // 头一次拽下来打不死，最多剩三成就爬回去，要再拽一次
    expect(lowest[0]).toBeGreaterThanOrEqual(0.3);
    expect(lowest.at(-1)).toBe(0);
    // 老莫提醒一次，目标回到钩住、绕缆；下一场雨提前到半分钟内
    expect(play.events('line').filter(({ id }) => id === 'king_back')).toHaveLength(1);
    expect(['hook_king', 'wind_king']).toContain(goalAfterClimb);
    expect(dry).toBeGreaterThan(28);
    expect(dry).toBeLessThan(31);
    expect(phases.slice(0, 4)).toEqual(['woken', 'loosened', 'dragged', 'down']);
    expect(phases.slice(-2)).toEqual(['exposed', 'dead']);
    // 头一次绕三圈，往后两圈；拽下来的路上不再多绕
    expect(play.events('cable').length).toBe(2 * play.events('taut').length + 1);
    expect([...watched]).toEqual(['drag', 'hard', 'dying']);
    expect(play.state.hunter.carrying?.kind).toBe('king_arm');
    // 回去的箭头正穿过尸体：一直往前走就过得去，不会顶在它头上
    const [head] = play.session.foes.boss!.bulk().map(({ position }) => position);
    const goal = play.state.waypoint!;
    const yaw = yawTo(head, goal);
    play.teleport(head[0] - Math.sin(yaw) * 2.2, head[2] - Math.cos(yaw) * 2.2, yaw);
    const before = planar(play.state.hunter.position, goal);
    const isThrough = play.run(
      6,
      () => planar(play.state.hunter.position, goal) < before - 4.4,
      () => (play.controls.intent.forward = 1),
    );
    expect(isThrough).toBe(true);
    const isAway = play.run(25, () => play.state.hunter.position[2] > -38, keepPlaying);
    expect(isAway).toBe(true);
  });
});
