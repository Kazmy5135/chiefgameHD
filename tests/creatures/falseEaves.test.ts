import { describe, expect, it } from 'vitest';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import { horizontalDistance } from '../../src/plugins/creatures/math/vector.ts';
import { Stage, type StageOptions } from '../../tools/creatures/stage.ts';
import { names, record, runUntil, shoot } from './scenario.ts';

/** 天气一轮里的第几秒：雨刚停不久、正下着。 */
const DRY = 5;
const RAINING = 66;

function scene(options: StageOptions): { stage: Stage; roof: Creature } {
  const stage = new Stage(options);
  return { stage, roof: stage.spawn('false_eaves') };
}

/** 被打一下，站起来追人。 */
function roused(options: StageOptions): { stage: Stage; roof: Creature } {
  const { stage, roof } = scene(options);
  stage.run(2);
  shoot(roof, 'roof');
  runUntil(stage, roof, 'stalk', 6);
  return { stage, roof };
}

describe('借檐的', () => {
  it('没人时像真棚子：骨头一动不动', () => {
    const { stage, roof } = scene({ weather: DRY });
    stage.run(2);
    const body = roof.pose.skeleton.indexOf('body');
    const heights: number[] = [];
    stage.run(8, () => heights.push(roof.pose.worldPosition[body][1]));
    expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(0.002);
    expect(roof.stateName).toBe('disguise');
  });

  it('有人走近只掀眼皮，不站起来；人走远了接着装', () => {
    const { stage, roof } = scene({ weather: DRY, hunter: [0, 0, 4], still: true });
    const entries = names(record(stage, 6));
    expect(entries).toEqual(['alert', 'lurk']);
    stage.hunter!.position[2] = 12;
    stage.run(0.5);
    expect(roof.stateName).toBe('disguise');
  });

  it('下雨时站到底下满 3 秒就被端走，换个地方放下', () => {
    const { stage, roof } = scene({ weather: RAINING, hunter: [0, 0, 0.2], still: true });
    const entries = record(stage, 5);
    const lured = entries.find(({ to }) => to === 'lured')!;
    const carry = entries.find(({ to }) => to === 'carry')!;
    expect(carry.at - lured.at).toBeGreaterThanOrEqual(3);
    runUntil(stage, roof, 'haul', 3);
    expect(roof.held).toBeDefined();
    runUntil(stage, roof, 'retreat', 9);
    expect(roof.held).toBeUndefined();
    expect(horizontalDistance(stage.hunter!.position, [0, 0, 0])).toBeGreaterThan(2);
  });

  it('端着人时挨够 150 伤害就提前放下', () => {
    const { stage, roof } = scene({ weather: RAINING, hunter: [0, 0, 0.2], still: true });
    runUntil(stage, roof, 'haul', 10);
    stage.run(0.5);
    shoot(roof, 'palate', { damage: 80 });
    stage.run(0.1);
    expect(roof.stateName).toBe('drop');
    stage.run(1);
    expect(roof.held).toBeUndefined();
  });

  it('底下的人躲开了，端走时扑空也不会一直举着空笼子走', () => {
    const { stage, roof } = scene({ weather: RAINING, hunter: [0, 0, 0.2], still: true });
    runUntil(stage, roof, 'carry', 6);
    stage.hunter!.position[2] = 6;
    const entries = record(stage, 3);
    expect(names(entries)).toEqual(['haul', 'drop']);
    expect(entries[1].at - entries[0].at).toBeLessThan(0.5);
  });

  it('不下雨时在底下打它，它合嘴咬下来', () => {
    const { stage, roof } = scene({ weather: DRY, hunter: [0, 0, 0.2], still: true });
    runUntil(stage, roof, 'lured', 3);
    shoot(roof, 'palate', { damage: 20 });
    const strikes: string[] = [];
    record(stage, 2.5, (events) => {
      for (const event of events) if (event.type === 'strike') strikes.push(event.kind);
    });
    expect(strikes).toEqual(['bite']);
  });

  it('哪边跺脚看人站在哪边', () => {
    const picked = (x: number, z: number): string => {
      const { stage } = roused({ weather: DRY, hunter: [x, 0, z], still: true });
      return names(record(stage, 12)).find((state) => state.startsWith('stomp'))!;
    };
    expect(picked(1.2, 2.2)).toBe('stomp_l1');
    expect(picked(-1.2, 2.2)).toBe('stomp_r1');
    expect(picked(1.2, -2)).toBe('stomp_l2');
    expect(picked(-1.2, -2)).toBe('stomp_r2');
  });

  it.each(['l', 'r'])('打断前腿就往那边跪下，过一阵再撑起来（%s）', (side) => {
    const { stage, roof } = roused({ weather: DRY, hunter: [0, 0, 6], still: true });
    shoot(roof, `leg_${side}1`, { impact: 230 });
    const entries = record(stage, 12);
    expect(names(entries).slice(0, 2)).toEqual([`kneel_${side}`, `unkneel_${side}`]);
    expect(entries[1].at - entries[0].at).toBeGreaterThan(7);
  });

  it('打别处破防只抖一下铁皮', () => {
    const { stage, roof } = roused({ weather: DRY, hunter: [0, 0, 6], still: true });
    shoot(roof, 'roof', { impact: 230 });
    expect(names(record(stage, 2)).slice(0, 2)).toEqual(['ruffle', 'stalk']);
  });

  it('钉满四颗就老实当棚子，下一场雨停了才死', () => {
    const { stage, roof } = roused({ weather: 50, hunter: [0, 0, 6], still: true });
    for (let i = 0; i < 3; i++) {
      shoot(roof, 'roof', { kind: 'nail' });
      stage.run(0.1);
    }
    expect(roof.stateName).not.toBe('struggle');
    shoot(roof, 'roof', { kind: 'nail' });
    const entries = record(stage, 45);
    expect(names(entries)).toEqual(['struggle', 'nailed', 'nailed_rain', 'death']);
    expect(roof.legError).toBeLessThan(0.02);
  });

  it('下雨时没人，享受够了，雨停接着装；追丢了人也重新蹲下', () => {
    const { stage } = scene({ weather: 60 });
    expect(names(record(stage, 40))).toEqual(['bask', 'disguise']);
    const chase = roused({ weather: DRY, hunter: [0, 0, 6], still: true });
    chase.stage.hunter!.position[2] = 40;
    expect(names(record(chase.stage, 14))).toEqual(['settle', 'disguise']);
  });

  it('血打光就趴下，之后不再动', () => {
    const { stage, roof } = roused({ weather: DRY, hunter: [0, 0, 3] });
    shoot(roof, 'palate', { damage: 600 });
    expect(names(record(stage, 10))).toEqual(['death']);
  });
});
