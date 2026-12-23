import { describe, expect, it } from 'vitest';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import { horizontalDistance } from '../../src/plugins/creatures/math/vector.ts';
import { Stage, type StageOptions } from '../../tools/creatures/stage.ts';
import { names, record, runUntil, shoot } from './scenario.ts';

/** 天气一轮里的第几秒：雨刚停不久、马上要下。 */
const DRY = 5;
const BEFORE_RAIN = 62;

/** 凉着醒来，正要追人。 */
function awake(options: StageOptions): { stage: Stage; stoker: Creature } {
  const stage = new Stage(options);
  const stoker = stage.spawn('stoker', { meters: { heat: 0 } });
  stage.run(0.1);
  shoot(stoker, 'firebox');
  runUntil(stage, stoker, 'stalk', 8);
  return { stage, stoker };
}

/** 朝远处的人走 3 秒，平均每秒走多少米。 */
function pace(heat: number): number {
  const { stage, stoker } = awake({ weather: DRY, hunter: [0, 0, 11], still: true });
  stage.hunter!.position[2] = 17;
  stoker.meters.set('heat', heat);
  stage.run(1);
  const from = [...stoker.mover.position];
  stage.run(3);
  return horizontalDistance(from, stoker.mover.position) / 3;
}

describe('添煤的', () => {
  it('睡着时不理远处的人，走近或挨打才醒', () => {
    const stage = new Stage({ weather: DRY, hunter: [0, 0, 9], still: true });
    stage.spawn('stoker');
    expect(record(stage, 5)).toEqual([]);
    stage.hunter!.position[2] = 6;
    expect(names(record(stage, 7)).slice(0, 4)).toEqual(['wake', 'idle', 'alert', 'stalk']);
  });

  it('凉的快，热的慢', () => {
    const cold = pace(0);
    const hot = pace(25);
    expect(cold).toBeGreaterThan(hot * 1.5);
    expect(hot).toBeGreaterThan(0.5);
  });

  it('不下雨越来越热，直到过热；一淋雨就停下来冷透', () => {
    const { stage, stoker } = awake({ weather: DRY, hunter: [0, 0, 6] });
    const entries = names(record(stage, 58 - DRY));
    expect(entries).toEqual(expect.arrayContaining(['stalk_hot', 'overheat']));
    runUntil(stage, stoker, 'quench', 10);
    runUntil(stage, stoker, 'stalk', 10);
    expect(stoker.meters.read('heat')).toBeLessThanOrEqual(1);
  });

  it('下雨时在屋檐底下会走出去淋雨', () => {
    const shelters = [{ min: [-3, -1, -3], max: [3, 3, 3] }];
    const { stage, stoker } = awake({ weather: 58, hunter: [0, 0, 3], still: true, shelters });
    stoker.meters.set('heat', 30);
    runUntil(stage, stoker, 'seek_rain', 20);
    runUntil(stage, stoker, 'quench', 10);
    expect(Math.max(...stoker.mover.position.map(Math.abs))).toBeGreaterThan(3);
  });

  it('热的时候挨冻会炸开，凉的时候不会', () => {
    const frozen = (heat: number): string[] => {
      const { stage, stoker } = awake({ weather: DRY, hunter: [0, 0, 11], still: true });
      stoker.meters.set('heat', heat);
      shoot(stoker, 'firebox', { kind: 'cryo' });
      return names(record(stage, 0.2));
    };
    expect(frozen(30)).toContain('crack');
    expect(frozen(0)).not.toContain('crack');
  });

  it('撞上硬东西会晕，破防会趔趄，之后都接着追', () => {
    const { stage, stoker } = awake({ weather: DRY, hunter: [0, 0, 11], still: true });
    shoot(stoker, 'firebox', { kind: 'crash' });
    stage.run(0.1);
    expect(stoker.stateName).toBe('dazed');
    runUntil(stage, stoker, 'stalk', 6);
    shoot(stoker, 'firebox', { impact: 400 });
    stage.run(0.1);
    expect(stoker.stateName).toBe('stagger');
    runUntil(stage, stoker, 'stalk', 6);
  });

  it('远处冲撞，近处抡锹、砸、吐火', () => {
    const { stage } = awake({ weather: DRY, hunter: [0, 0, 6] });
    const kinds = new Set<string>();
    const entries = record(stage, 55, (events) => {
      for (const event of events) if (event.type === 'strike') kinds.add(event.kind);
    });
    expect(names(entries)).toEqual(expect.arrayContaining(['ram', 'shovel', 'smash', 'breath']));
    expect(kinds.size).toBeGreaterThanOrEqual(3);
  });

  it('血打光就倒下，不再动手', () => {
    const { stage, stoker } = awake({ weather: BEFORE_RAIN, hunter: [0, 0, 3] });
    shoot(stoker, 'shoulder_l', { damage: 2000 });
    const strikes: string[] = [];
    const entries = record(stage, 10, (events) => {
      for (const event of events) if (event.type === 'strike') strikes.push(event.kind);
    });
    expect(names(entries)).toEqual(['death']);
    expect(strikes).toEqual([]);
  });
});
