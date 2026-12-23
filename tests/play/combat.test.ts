import { describe, expect, it } from 'vitest';
import { FIXED_STEP } from '../../src/engine/core/clock.ts';
import { planar } from '../../src/play/math.ts';
import { Pilot } from '../../src/play/pilot.ts';
import type { Foe } from '../../src/play/scene/creatures.ts';
import { PlayBench } from '../../tools/play/bench.ts';

function against(name: string, x: number, z: number): { play: PlayBench; foe: Foe } {
  const play = new PlayBench({ creatures: (one) => one === name });
  play.start();
  play.teleport(x, z);
  play.run(1);
  return { play, foe: play.session.foes.all[0] };
}

describe('打第一只沸蟹', () => {
  it('走到身边挨得到打，锤得死，割得到脂囊', () => {
    const { play, foe } = against('crab_walkway_west', 3.6, 6);
    const pilot = new Pilot(play.session);
    const fight = (): void => {
      play.session.control['parts'].wounds.health = 150;
      pilot.update(FIXED_STEP);
    };
    const isKilled = play.run(90, () => foe.isDead, fight);
    const hits = play.events('hit').filter(({ weapon }) => weapon === 'hammer');
    console.log('锤中', hits.length, '挨打', play.events('hurt').length, '用时', play.time.toFixed(0));
    console.log(
      hits.map(({ part, damage }) => `${part} ${damage.toFixed(0)}`).join('、'),
      foe.state,
      foe.position,
    );
    expect(isKilled, `还剩 ${foe.health.left.toFixed(0)}，状态 ${foe.state}`).toBe(true);
    expect(planar(foe.position, play.state.hunter.position)).toBeLessThan(4);
    expect(
      play.run(12, () => play.state.goods.length > 0, fight),
      '割不到',
    ).toBe(true);
    expect(play.state.goods[0].kind).toBe('crab_fat');
  });

  it('输入到出手不超过 0.1 秒', () => {
    const { play } = against('none', 3.6, 6);
    play.controls.press('attack');
    play.run(0.05);
    expect(play.state.hunter.action.name).toBe('swing_1');
  });

  it('三连接得上，一下不超过 0.7 秒', () => {
    const { play } = against('none', 3.6, 6);
    const names = new Set<string>();
    play.run(2, undefined, () => {
      play.controls.press('attack');
      names.add(play.state.hunter.action.name);
    });
    expect([...names]).toEqual(expect.arrayContaining(['swing_1', 'swing_2', 'swing_3']));
    expect(
      play.events('action').filter(({ name }) => name.startsWith('swing')).length,
    ).toBeGreaterThanOrEqual(3);
  });

  it('按住先抡一下再蓄力，松手砸下去', () => {
    const { play } = against('none', 3.6, 6);
    play.controls.press('attack');
    play.controls.intent.isAttackHeld = true;
    play.run(1.7);
    expect(play.state.hunter.action.name).toBe('charge');
    expect(play.state.hunter.charge).toBeCloseTo(1);
    play.controls.intent.isAttackHeld = false;
    play.run(0.5);
    expect(play.events('action').map(({ name }) => name)).toEqual(['swing_1', 'charge', 'smash']);
    expect(play.events('clang')).toHaveLength(1);
  });
});
