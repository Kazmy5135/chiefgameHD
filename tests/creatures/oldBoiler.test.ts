import { describe, expect, it } from 'vitest';
import { FIXED_STEP } from '#engine';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import { vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { Stage, type StageOptions } from '../../tools/creatures/stage.ts';
import { names, record, runUntil, shoot } from './scenario.ts';

/** 天气一轮里的第几秒：雨刚停不久、马上要下；雨停在下一轮的 0 秒。 */
const DRY = 3;
const BEFORE_RAIN = 64;
const RAIN_LENGTH = 25;
const VALVES = ['valve_l1', 'valve_l2', 'valve_l3', 'valve_r1', 'valve_r2', 'valve_r3'];

function scene(
  options: StageOptions,
  meters: Record<string, number> = {},
): { stage: Stage; boiler: Creature } {
  const stage = new Stage(options);
  return { stage, boiler: stage.spawn('old_boiler', { meters }) };
}

/** 被打醒，站好了正在走。 */
function awake(
  options: StageOptions,
  meters: Record<string, number> = {},
): { stage: Stage; boiler: Creature } {
  const { stage, boiler } = scene(options, meters);
  stage.run(0.1);
  shoot(boiler, 'shell_3');
  runUntil(stage, boiler, 'prowl', 9);
  return { stage, boiler };
}

function closeValves(boiler: Creature, count: number): void {
  VALVES.forEach((valve, i) => boiler.meters.set(valve, i < count ? 1 : 0));
}

/** 关死全部阀、压力顶满，下一步就爆。 */
function burst(boiler: Creature): void {
  closeValves(boiler, VALVES.length);
  boiler.meters.set('pressure', 100);
}

const feet = (boiler: Creature): number[][] =>
  boiler.pose.skeleton.names
    .filter((name) => /^leg_.\d_foot$/.test(name))
    .map((name) => [...boiler.pose.worldPosition[boiler.pose.skeleton.indexOf(name)]]);

describe('老汽包', () => {
  it('装成废锅炉；底下有人又下雨满 5 秒才醒，醒来不踩人', () => {
    const { stage, boiler } = scene({ weather: BEFORE_RAIN, hunter: [0, 0, 0], still: true });
    const entries = record(stage, 5.5);
    expect(names(entries)).toEqual(['felt']);
    const planted = feet(boiler);
    const strikes: string[] = [];
    const later = record(stage, 8, (events) => {
      for (const event of events) if (event.type === 'strike') strikes.push(event.kind);
    });
    expect(names(later).slice(0, 2)).toEqual(['wake', 'drink']);
    expect(strikes).toEqual([]);
    feet(boiler).forEach((foot, i) => expect(vec3.distance(foot, planted[i])).toBeLessThan(0.02));
  });

  it.each([0, 1, 2, 3])(
    '第 %i 阶段：从落雨到停雨四只脚一步不挪，绝不踩、不坐、不冲，雨里爆缝也一样',
    (level) => {
      for (const seed of [1, 2, 3, 4]) {
        const z = [0.5, 3, 6, 9][seed - 1];
        const { stage, boiler } = awake({ weather: 35, hunter: [0, 0, z], seed }, { stage: level });
        if (seed % 2 === 0) closeValves(boiler, 5);
        while (stage.time < 30 + FIXED_STEP) stage.run(FIXED_STEP);
        const planted = feet(boiler);
        let moved = 0;
        const entries = record(stage, RAIN_LENGTH - 0.1, () => {
          feet(boiler).forEach((foot, i) => {
            moved = Math.max(moved, vec3.distance(foot, planted[i]));
          });
        });
        expect(moved, `种子 ${seed}`).toBeLessThan(0.02);
        expect(names(entries).filter((state) => /stomp|sit|charge|prowl/.test(state))).toEqual([]);
      }
    },
  );

  it.each([
    [0, false],
    [4, false],
    [5, true],
    [6, true],
  ])('关了 %i 只阀，下完一场雨爆不爆：%s', (count, bursts) => {
    const { stage, boiler } = awake({ weather: 40, hunter: [0, 0, 30], still: true });
    closeValves(boiler, count);
    boiler.meters.set('pressure', 0);
    // 手会去掰前面那对，这里只看阀和压力的账，一直冻着不让掰。
    const freeze = (): void =>
      ['valve_l1', 'valve_r1'].forEach((part) => shoot(boiler, part, { kind: 'cryo' }));
    const entries = names(record(stage, 45, freeze));
    expect(entries.includes('burst')).toBe(bursts);
  });

  it('爆缝后压力掉回 30，瘫 14 秒，合上再起来', () => {
    const { stage, boiler } = awake({ weather: DRY, hunter: [0, 0, 6], still: true });
    burst(boiler);
    const entries = record(stage, 21);
    expect(names(entries).slice(0, 3)).toEqual(['burst', 'reseal', 'prowl']);
    expect(entries[1].at - entries[0].at).toBeGreaterThan(14);
    expect(boiler.meters.read('stage')).toBe(1);
    expect(boiler.meters.read('pressure')).toBeLessThan(45);
  });

  it('一次爆缝平均顶开两只阀', () => {
    const { stage, boiler } = awake({ weather: DRY, hunter: [0, 0, 30], still: true });
    const times = 8;
    let opened = 0;
    for (let i = 0; i < times; i++) {
      burst(boiler);
      runUntil(stage, boiler, 'burst', 1);
      stage.run(1);
      opened += VALVES.filter((valve) => boiler.meters.read(valve) === 0).length;
      runUntil(stage, boiler, 'prowl', 60);
    }
    expect(opened / times).toBeGreaterThan(1);
    expect(opened / times).toBeLessThan(3);
  });

  it('爆第几次就露几道缝：一道、两道、四道；露出来的伤害乘 2，没露的还是一成', () => {
    const open = (before: number): number => {
      const { stage, boiler } = awake({ weather: DRY, hunter: [0, 0, 30], still: true }, { stage: before });
      burst(boiler);
      stage.run(5);
      return ['seam_1', 'seam_2', 'seam_3', 'seam_4'].filter(
        (part) => shoot(boiler, part, { damage: 10 }).damage === 20,
      ).length;
    };
    expect([open(0), open(1), open(2)]).toEqual([1, 2, 4]);
  });

  it('瘫着时后半截底下还蹲得下人', () => {
    const { stage, boiler } = awake({ weather: DRY, hunter: [0, 0, 30], still: true });
    burst(boiler);
    stage.run(4);
    let lowest = Infinity;
    stage.run(8, () => {
      const at = boiler.pose.worldPosition[boiler.pose.skeleton.indexOf('stern')];
      lowest = Math.min(lowest, at[1] - 2.57);
    });
    expect(lowest).toBeGreaterThan(1.6);
  });

  it('伸手抓住人拖进炉门嚼，一共 45；打手 250 就松，手挨的不算总血', () => {
    const caught = (): { stage: Stage; boiler: Creature } => {
      const { stage, boiler } = awake({ weather: DRY, hunter: [0, 0, 7], still: true });
      const limit = 40;
      for (let i = 0; i < limit * 60 && !boiler.stateName.startsWith('chew'); i++) stage.run(1 / 60);
      expect(boiler.stateName).toMatch(/^chew/);
      return { stage, boiler };
    };
    const eaten = caught();
    let damage = 0;
    record(eaten.stage, 4.6, (events) => {
      for (const event of events)
        if (event.type === 'strike' && event.kind === 'chew') damage += event.damage;
    });
    expect(damage).toBe(45);
    expect(eaten.boiler.held).toBeUndefined();

    const { stage, boiler } = caught();
    stage.run(0.5);
    const before = boiler.vitals.health;
    const hand = boiler.stateName.endsWith('l') ? 'hand_l' : 'hand_r';
    shoot(boiler, hand, { damage: 260 });
    expect(boiler.vitals.health).toBe(before);
    stage.run(0.1);
    expect(boiler.stateName).toBe('flinch');
    expect(boiler.held).toBeUndefined();
  });

  it('手把关上的前阀掰开；打手就掰不成', () => {
    const { stage, boiler } = awake({ weather: DRY, hunter: [0, 0, 20], still: true });
    boiler.meters.set('valve_l1', 1);
    runUntil(stage, boiler, 'pry_l', 15);
    stage.run(1);
    shoot(boiler, 'hand_l', { damage: 260 });
    stage.run(4);
    expect(boiler.meters.read('valve_l1')).toBe(1);
    runUntil(stage, boiler, 'pry_l', 20);
    stage.run(3.5);
    expect(boiler.meters.read('valve_l1')).toBe(0);
  });

  it('冻住的前阀 8 秒掰不开，掰到一半冻上就缩手', () => {
    const { stage, boiler } = awake({ weather: DRY, hunter: [0, 0, 20], still: true });
    boiler.meters.set('valve_l1', 1);
    shoot(boiler, 'valve_l1', { kind: 'cryo' });
    expect(names(record(stage, 7.9))).not.toContain('pry_l');
    runUntil(stage, boiler, 'pry_l', 10);
    stage.run(1);
    shoot(boiler, 'valve_l1', { kind: 'cryo' });
    stage.run(0.1);
    expect(boiler.stateName).toBe('flinch');
    expect(boiler.meters.read('valve_l1')).toBe(1);
  });

  it('侧喷只从开着的阀往外喷', () => {
    const sprayed = (closed: number): boolean => {
      const { stage, boiler } = awake({ weather: DRY, hunter: [3.4, 0, 0], still: true }, { stage: 2 });
      closeValves(boiler, closed);
      runUntil(stage, boiler, 'vent', 60);
      // 站到最后那只阀跟前；前面那只可能中途被手掰开。
      const [x, , z] = boiler.pose.worldPosition[boiler.pose.skeleton.indexOf('valve_l3')];
      stage.hunter!.position[0] = x + 1.2 * Math.cos(boiler.mover.yaw);
      stage.hunter!.position[2] = z - 1.2 * Math.sin(boiler.mover.yaw);
      let hit = false;
      stage.run(3, (events) => {
        hit ||= events.some((event) => event.type === 'strike' && event.kind === 'steam');
      });
      return hit;
    };
    expect(sprayed(0)).toBe(true);
    expect(sprayed(3)).toBe(false);
  });

  it('第一次爆缝前不冲、不坐、不漏灰、不侧喷；之后都会', () => {
    const used = (stageMeter: number): Set<string> => {
      const all = new Set<string>();
      for (const [seed, z] of [
        [1, 0.5],
        [2, 9],
        [3, 3],
      ]) {
        const { stage } = awake(
          { weather: DRY, hunter: [0, 0, z], seed, still: z < 1 },
          { stage: stageMeter },
        );
        for (const state of names(record(stage, 45))) all.add(state);
      }
      return all;
    };
    const early = used(0);
    const late = used(2);
    for (const state of ['charge', 'sit', 'ash', 'vent']) {
      expect(early.has(state), state).toBe(false);
      expect(late.has(state), state).toBe(true);
    }
    expect([...early].some((state) => state.startsWith('stomp'))).toBe(true);
  });

  it('远处没人就站着；外壳很厚，缝里才打得死；死后不再动手', () => {
    const { stage, boiler } = awake({ weather: DRY, hunter: [0, 0, 4], still: true });
    expect(shoot(boiler, 'shell_3', { damage: 100 }).damage).toBeCloseTo(10);
    stage.hunter!.position[2] = 60;
    runUntil(stage, boiler, 'idle', 8);
    shoot(boiler, 'shell_3', { damage: 100000 });
    const strikes: string[] = [];
    const entries = record(stage, 14, (events) => {
      for (const event of events) if (event.type === 'strike') strikes.push(event.kind);
    });
    expect(names(entries)).toEqual(['death']);
    expect(strikes).toEqual([]);
  });
});
