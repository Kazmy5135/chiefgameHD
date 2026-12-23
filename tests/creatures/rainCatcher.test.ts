import { describe, expect, it } from 'vitest';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import { vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { Stage, type StageOptions } from '../../tools/creatures/stage.ts';
import { names, record, runUntil, shoot } from './scenario.ts';

/** 天气一轮里的第几秒：雨刚停不久、马上要下。 */
const DRY = 5;
const BEFORE_RAIN = 64;

/** 带着这么多水，正在追人。 */
function chasing(water: number, options: StageOptions): { stage: Stage; catcher: Creature } {
  const stage = new Stage(options);
  const catcher = stage.spawn('rain_catcher', { meters: { water } });
  const walking = (): boolean => ['stalk', 'stalk_full', 'parched'].includes(catcher.stateName);
  for (let i = 0; i < 600 && !walking(); i++) stage.run(1 / 60);
  expect(walking()).toBe(true);
  return { stage, catcher };
}

/** 接下来一段时间里打出了哪些攻击。 */
function strikes(stage: Stage, seconds: number): string[] {
  const kinds: string[] = [];
  stage.run(seconds, (events) => {
    for (const event of events) if (event.type === 'strike') kinds.push(event.kind);
  });
  return kinds;
}

/** 走直线时每秒走多少米，身子左右晃多少度。 */
function gait(water: number): { speed: number; roll: number } {
  const { stage, catcher } = chasing(water, { weather: DRY, hunter: [0, 0, 11], still: true });
  stage.hunter!.position[2] = 17;
  stage.run(1);
  const tank = catcher.pose.skeleton.indexOf('tank');
  const from: number[] = [...catcher.mover.position];
  let roll = 0;
  stage.run(4, () => {
    const [x] = catcher.pose.worldPosition[catcher.pose.skeleton.indexOf('neck_1')];
    roll = Math.max(roll, Math.abs(x - catcher.pose.worldPosition[tank][0]));
  });
  return { speed: vec3.distance(from, catcher.mover.position) / 4, roll };
}

describe('接雨的', () => {
  it('下雨就仰头站着喝，水涨起来，打它也不动；雨停了才转过来', () => {
    const stage = new Stage({ weather: BEFORE_RAIN, hunter: [0, 0, 6], still: true });
    const catcher = stage.spawn('rain_catcher', { meters: { water: 10 } });
    runUntil(stage, catcher, 'drink', 10);
    const from: number[] = [...catcher.mover.position];
    stage.run(8);
    shoot(catcher, 'tank', { damage: 100, impact: 400 });
    stage.run(1);
    expect(catcher.stateName).toBe('drink');
    stage.run(9);
    expect(catcher.meters.read('water')).toBeGreaterThan(75);
    expect(vec3.distance(from, catcher.mover.position)).toBeLessThan(0.3);
    runUntil(stage, catcher, 'alert', 12);
  });

  it('下雨时在屋檐底下会先走到露天再喝', () => {
    const shelters = [{ min: [-3, -1, -3], max: [3, 3, 3] }];
    const { stage, catcher } = chasing(40, { weather: 60, hunter: [0, 0, 2], still: true, shelters });
    runUntil(stage, catcher, 'seek_rain', 20);
    runUntil(stage, catcher, 'drink', 12);
    expect(Math.max(...catcher.mover.position.map(Math.abs))).toBeGreaterThan(3);
  });

  it('满水走得慢、晃得厉害，快空了走得快', () => {
    const full = gait(100);
    const half = gait(50);
    const empty = gait(5);
    expect(full.speed).toBeLessThan(half.speed);
    expect(half.speed).toBeLessThan(empty.speed);
    expect(full.roll).toBeGreaterThan(empty.roll);
  });

  it('远处泼水，耗四分之一；冻过的 6 秒里泼不出来', () => {
    const { stage, catcher } = chasing(65, { weather: DRY, hunter: [0, 0, 5.5], still: true });
    runUntil(stage, catcher, 'spray', 6);
    expect(strikes(stage, 3.5)).toContain('spray');
    expect(catcher.meters.read('water')).toBeCloseTo(40, 0);

    const cold = chasing(65, { weather: DRY, hunter: [0, 0, 7], still: true });
    shoot(cold.catcher, 'tank', { kind: 'cryo' });
    const entries = names(record(cold.stage, 5.5));
    expect(entries[0]).toBe('frozen');
    expect(entries).not.toContain('spray');
  });

  it('近处倒头，耗一半', () => {
    const { stage, catcher } = chasing(70, { weather: DRY, hunter: [0, 0, 3], still: true });
    runUntil(stage, catcher, 'dump', 8);
    const before = catcher.meters.read('water');
    expect(strikes(stage, 3)).toContain('dump');
    expect(before - catcher.meters.read('water')).toBeCloseTo(50, 0);
  });

  it('水快没了就只推人', () => {
    const { stage } = chasing(10, { weather: DRY, hunter: [0, 0, 5] });
    const entries = names(record(stage, 40));
    expect(entries).toContain('shove');
    expect(entries).not.toContain('spray');
    expect(entries).not.toContain('dump');
  });

  it.each([
    ['打碎玻璃管', 'gauge', 'bullet', 2],
    ['拧开排水轮', 'drain', 'drain', 1],
  ])('%s，水漏光，坐下来歇一阵', (_, part, kind, hits) => {
    const { stage, catcher } = chasing(80, { weather: DRY, hunter: [0, 0, 9], still: true });
    for (let i = 0; i < hits; i++) {
      shoot(catcher, part, { kind });
      stage.run(1 / 30);
    }
    expect(catcher.stateName).toBe('leak');
    stage.run(5);
    expect(catcher.meters.read('water')).toBe(0);
    runUntil(stage, catcher, 'parched', 4);
  });

  it('喝着水也能打碎玻璃管', () => {
    const stage = new Stage({ weather: BEFORE_RAIN, hunter: [0, 0, 6], still: true });
    const catcher = stage.spawn('rain_catcher');
    runUntil(stage, catcher, 'drink', 10);
    stage.run(3);
    shoot(catcher, 'gauge');
    stage.run(0.1);
    shoot(catcher, 'gauge');
    stage.run(0.1);
    expect(catcher.stateName).toBe('leak');
  });

  it('水多时一钩就倒，躺够了自己爬起来；水少时钩不倒', () => {
    const { stage, catcher } = chasing(90, { weather: DRY, hunter: [0, 0, 9], still: true });
    shoot(catcher, 'tank', { kind: 'hook' });
    const entries = record(stage, 11);
    expect(names(entries).slice(0, 2)).toEqual(['topple', 'getup']);
    expect(entries[1].at - entries[0].at).toBeGreaterThan(7);
    const light = chasing(50, { weather: DRY, hunter: [0, 0, 9], still: true });
    shoot(light.catcher, 'tank', { kind: 'hook' });
    expect(names(record(light.stage, 0.5))).not.toContain('topple');
  });

  it('破防趔趄；血打光跪下、趴倒，水流光', () => {
    const { stage, catcher } = chasing(60, { weather: DRY, hunter: [0, 0, 9], still: true });
    shoot(catcher, 'tank', { impact: 300 });
    expect(names(record(stage, 0.2))).toEqual(['stagger']);
    shoot(catcher, 'gullet', { damage: 600 });
    expect(names(record(stage, 8))).toEqual(['death']);
    expect(catcher.meters.read('water')).toBe(0);
  });
});
