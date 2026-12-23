import { describe, expect, it } from 'vitest';
import type { WeatherState } from '../../../src/engine/index.ts';
import { bakeCurves, sampleCurve } from '../../../src/plugins/vfx/effects/curves.ts';
import { emissionSchema, type Emission } from '../../../src/plugins/vfx/effects/schema.ts';
import { BlockAllocator } from '../../../src/plugins/vfx/emitters/blockAllocator.ts';
import { EmissionClock, peakPopulation } from '../../../src/plugins/vfx/emitters/emissionClock.ts';
import { planSteps } from '../../../src/plugins/vfx/emitters/simulationPlan.ts';

const weather = { steam: 0.5, rain: 0, wetness: 0 } as WeatherState;
const emission = (values: object): Emission => emissionSchema.parse({ life: 1, ...values });

function run(clock: EmissionClock, seconds: number, dt = 1 / 60): number[] {
  return Array.from({ length: Math.round(seconds / dt) }, () => clock.step(dt, 1, weather).count);
}
const total = (counts: number[]): number => counts.reduce((sum, count) => sum + count, 0);

describe('发射时钟', () => {
  it('按速率放，零头不丢', () => {
    expect(total(run(new EmissionClock(emission({ rate: 7 }), 1, 1), 10))).toBeCloseTo(70, -0.5);
  });

  it('序号连续，不跳不重', () => {
    const clock = new EmissionClock(emission({ rate: 33, gust: { amount: 0.8, period: 0.3 } }), 5, 1);
    let expected = 0;
    for (let i = 0; i < 300; i++) {
      const { first, count } = clock.step(1 / 60, 1, weather);
      expect(first).toBe(expected);
      expected += count;
    }
  });

  it('到点放一批，重开后再放一次', () => {
    const clock = new EmissionClock(emission({ bursts: [{ time: 0.1, count: 20 }] }), 1, 1);
    expect(total(run(clock, 1))).toBe(20);
    clock.restart();
    expect(total(run(clock, 1))).toBe(20);
  });

  it('只有一个的，画质和强度打折后也还放得出来', () => {
    const single = emission({ bursts: [{ time: 0, count: 1 }] });
    expect(new EmissionClock(single, 1, 0.5).step(0.1, 0.5, weather).count).toBe(1);
    expect(new EmissionClock(single, 1, 0.5).step(0.1, 0, weather).count).toBe(0);
    expect(peakPopulation(single, 0.25)).toBe(1);
  });

  it('长明的只在开头放一次', () => {
    expect(run(new EmissionClock(emission({ sustain: 2 }), 1, 1), 0.1)).toEqual([2, 0, 0, 0, 0, 0]);
  });

  it('跟着天气走', () => {
    const rate = { rate: 100, weather: { channel: 'steam', influence: 1 } };
    expect(total(run(new EmissionClock(emission(rate), 1, 1), 2))).toBeCloseTo(100, -0.5);
  });

  it('反着跟天气走：湿了就少', () => {
    const rate = { rate: 100, weather: { channel: 'steam', influence: -0.8 } };
    expect(total(run(new EmissionClock(emission(rate), 1, 1), 2))).toBeCloseTo(120, -0.5);
  });

  it('同样的种子结果一样，不同的种子不一样', () => {
    const settings = emission({ rate: 50, gust: { amount: 1, period: 0.2 } });
    const counts = (seed: number): number[] => run(new EmissionClock(settings, seed, 1), 2);
    expect(counts(3)).toEqual(counts(3));
    expect(counts(3)).not.toEqual(counts(4));
  });

  it('槽位够放同时活着的粒子', () => {
    const settings = emission({ rate: 40, life: [1, 2], gust: { amount: 0.5, period: 0.4 } });
    const counts = run(new EmissionClock(settings, 9, 1), 20);
    const window = 2 * 60;
    const alive = counts.map((_, end) => total(counts.slice(Math.max(0, end - window), end)));
    expect(Math.max(...alive)).toBeLessThanOrEqual(peakPopulation(settings, 1));
  });
});

describe('粒子槽', () => {
  it('不够时整个拒绝，不拿走一部分', () => {
    const allocator = new BlockAllocator(4);
    const held = allocator.allocate(3)!;
    expect(allocator.allocate(2)).toBeUndefined();
    allocator.release(held);
    expect(new Set(allocator.allocate(4)).size).toBe(4);
  });
});

describe('模拟分步', () => {
  it('静止时不模拟', () => expect(planSteps(0, 0)).toEqual([]));
  it('正常一帧走一步', () => expect(planSteps(1 / 60, 0)).toEqual([{ dt: 1 / 60, isWarmup: false }]));
  it('慢的一帧切开，总时长不变', () => {
    const steps = planSteps(0.08, 0);
    expect(steps.length).toBe(3);
    expect(steps.reduce((sum, { dt }) => sum + dt, 0)).toBeCloseTo(0.08);
  });
  it('先空跑再走正常的步', () => {
    const steps = planSteps(1 / 60, 2);
    expect(steps.filter(({ isWarmup }) => isWarmup).reduce((sum, { dt }) => sum + dt, 0)).toBeCloseTo(2);
    expect(steps.at(-1)!.isWarmup).toBe(false);
  });
});

describe('曲线', () => {
  it('两端之外保持不变，中间线性', () => {
    const keys: [number, number][] = [[0.2, 1], [0.6, 3]]; // prettier-ignore
    expect([0, 0.2, 0.4, 0.6, 1].map((t) => sampleCurve(keys, t))).toEqual([1, 1, 2, 3, 3]);
  });
  it('按分量交错', () => {
    const baked = bakeCurves([[[0, 2]], [[0, 0], [1, 1]]]); // prettier-ignore
    expect([...baked.slice(0, 4)]).toEqual([2, 0, 0, 0]);
    expect([...baked.slice(-4)]).toEqual([2, 1, 0, 0]);
  });
});
