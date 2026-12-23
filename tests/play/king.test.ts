import { describe, expect, it } from 'vitest';
import { FIXED_STEP } from '../../src/engine/core/clock.ts';
import { Pilot } from '../../src/play/pilot.ts';
import { PlayBench } from '../../tools/play/bench.ts';

/** 天气往前拨这么多秒：第一次拽下来就赶上雨，不用等它爬回去再拽一次。 */
const RAIN_SOONER = 25;

describe('打旧王', () => {
  it('断两条腕、钩住绕三圈拽下来、躲在干地里砸神经冠，割下主触腕扛走', () => {
    const play = new PlayBench({ creatures: (name) => name === 'sovereign' });
    play.start();
    play.weather.offset += RAIN_SOONER;
    play.teleport(-20, -54);
    const pilot = new Pilot(play.session);
    const isCarrying = play.run(
      90,
      () => play.state.hunter.carrying !== undefined,
      () => {
        // 只看打得通打不通，不让倒地打断
        play.session.control['parts'].wounds.health = 150;
        pilot.update(FIXED_STEP);
      },
    );
    // 一出场就睡着的也要说一声，声音靠它放低喘
    expect(play.events('creature')[0]).toMatchObject({ event: 'state', name: 'asleep' });
    const phases = play.events('boss').map(({ phase }) => phase);
    expect(isCarrying, phases.join('、')).toBe(true);
    expect(phases).toEqual(['woken', 'loosened', 'dragged', 'down', 'exposed', 'dead']);
    // 绕三圈算一次，拽下来的路上不再多绕
    expect(play.events('cable').length).toBe(3 * play.events('taut').length);
    expect(play.state.hunter.carrying?.kind).toBe('king_arm');
  }, 120_000);
});
