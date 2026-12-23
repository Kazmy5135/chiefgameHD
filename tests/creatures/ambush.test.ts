import { describe, expect, it } from 'vitest';
import type { AmbushOptions } from '../../src/plugins/creatures/behavior/ambush.ts';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import type { Ground } from '../../src/plugins/creatures/creature/ground.ts';
import { horizontalDistance, UP } from '../../src/plugins/creatures/math/vector.ts';
import { SCENES } from '../../tools/creatures/scenes.ts';
import { Stage, type StageOptions } from '../../tools/creatures/stage.ts';

/** 水底到台面，沸雨檐城里最高的一步。 */
const BED = -0.6;
const DECK = 0.5;
const SHORE = 6;
const POND: Ground = {
  project: ([x, , z]) => ({ position: [x, z < SHORE ? BED : DECK, z], normal: UP }),
};

function lurk(name: string, options: StageOptions, ambush: Partial<AmbushOptions> = {}): [Stage, Creature] {
  const stage = new Stage({ still: true, ...options });
  const creature = stage.spawn(name, { ambush: { path: [[0, 0, 12]], rouse: 8, ...ambush } });
  return [stage, creature];
}

const hit = (creature: Creature): void => {
  creature.receive({
    position: [0, 0.5, 0],
    direction: [0, 0, -1],
    damage: 5,
    impact: 1,
    kind: 'bullet',
  });
};

describe('埋伏', () => {
  it.each(['kettle_crab', 'false_eaves', 'rain_catcher', 'stoker'])(
    '%s 没人靠近时一轮天气下来一步不挪，惊动了才走到该去的地方',
    (name) => {
      const [stage, creature] = lurk(name, { hunter: [30, 0, 0], weather: 20 });
      stage.run(90);
      expect(horizontalDistance(creature.mover.position, [0, 0, 0])).toBeLessThan(0.05);
      creature.notify('rouse');
      let nearest = Infinity;
      stage.run(30, () => {
        nearest = Math.min(nearest, horizontalDistance(creature.mover.position, [0, 0, 12]));
      });
      expect(nearest).toBeLessThan(0.3);
    },
  );

  it('等的时候下雨照样缩壳', () => {
    const [stage, crab] = lurk('kettle_crab', { weather: 60 });
    stage.run(10);
    expect(crab.tags).toContain('tucked');
    expect(horizontalDistance(crab.mover.position, [0, 0, 0])).toBeLessThan(0.05);
  });

  it('猎手走近它要去的地方也会惊动，挨打也会', () => {
    const [near, crab] = lurk('kettle_crab', { hunter: [0, 0, 19] });
    near.run(4);
    expect(crab.mover.position[2]).toBeGreaterThan(1);
    const [alone, struck] = lurk('kettle_crab', {});
    hit(struck);
    alone.run(4);
    expect(struck.mover.position[2]).toBeGreaterThan(1);
  });

  it('按写的顺序绕着走', () => {
    const path: AmbushOptions['path'] = [
      [4, 0, 0],
      [4, 0, 8],
    ];
    const [stage, crab] = lurk('kettle_crab', {}, { path });
    crab.notify('rouse');
    let corner = Infinity;
    stage.run(15, () => (corner = Math.min(corner, horizontalDistance(crab.mover.position, path[0]))));
    expect(corner).toBeLessThan(0.7);
    expect(horizontalDistance(crab.mover.position, path[1])).toBeLessThan(3);
  });

  it.each(['kettle_crab', 'rain_catcher'])('%s 能从水底爬上台面', (name) => {
    const [stage, creature] = lurk(name, { ground: POND });
    creature.notify('rouse');
    stage.run(20);
    expect(creature.mover.position[2]).toBeGreaterThan(SHORE + 2);
    expect(creature.mover.position[1]).toBeCloseTo(DECK, 1);
  });

  it('没惊动时能摆成指定的站姿，醒了照常', () => {
    const stage = new Stage({ scene: SCENES.arch, hunter: [0, 0, 40], still: true });
    const king = stage.spawn('eaves_sovereign', { posture: 'king_shot04' });
    stage.run(20);
    expect(king.stateName).toBe('asleep');
    // 效果图里呼吸压得很轻，睡着的站姿是 0.6
    const breath = king.values[king.definition.rig.channels.indexOf('life')];
    expect(breath).toBeCloseTo(0.35, 1);
    hit(king);
    stage.run(8);
    expect(king.stateName).not.toBe('asleep');
  });

  it('没写怎么走过去的怪说清楚', () => {
    expect(() => lurk('old_boiler', {})).toThrow('entrance');
  });
});
