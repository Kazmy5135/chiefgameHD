import { describe, expect, it } from 'vitest';
import { waterDepthAt, Weather, weatherCycleSchema } from '../src/engine/weather/weather.ts';
import { readContent } from '../tools/lib/content.ts';

const cycle = readContent().load('weather/scald_cycle', weatherCycleSchema);

describe('Weather', () => {
  it('90 秒一轮，雨下约 25 秒', () => {
    const weather = new Weather(cycle);
    const seconds = Array.from({ length: 900 }, (_, i) => i / 10);
    const rainy = seconds.filter((time) => weather.sample(time).rain > 0.5).length / 10;
    expect(weather.period).toBe(90);
    expect(rainy).toBeGreaterThan(22);
    expect(rainy).toBeLessThan(28);
  });

  it('首尾相接，没有跳变', () => {
    const weather = new Weather(cycle);
    const [end, start] = [weather.sample(89.999), weather.sample(0)];
    expect(end.wetness).toBeCloseTo(1, 2);
    expect(Math.abs(end.sunIlluminance - start.sunIlluminance)).toBeLessThan(1.1);
  });

  it('暴雨里水涨 15 厘米，收雨后 12 秒退光，晴天的水面不动', () => {
    const weather = new Weather(cycle);
    const level = (time: number): number => weather.sample(time).waterLevel;
    expect([72, 85, 0, 4].map(level)).toEqual([0.15, 0.15, 0.15, 0.15]);
    expect(level(10)).toBeCloseTo(0.075);
    const clear = Array.from({ length: 50 }, (_, i) => 16 + i);
    expect(clear.map(level)).toEqual(clear.map(() => 0));
  });

  it('水涨了，原来露着的地方也没进水里', () => {
    const weather = new Weather({ ...cycle, base: { ...cycle.base, waterLevel: 0.15 }, keyframes: [] });
    expect([-0.12, 0.1, 0.5].map((y) => waterDepthAt(weather, y))).toEqual([
      expect.closeTo(0.27),
      expect.closeTo(0.05),
      0,
    ]);
  });

  it('字段各自插值，没写的字段保持基准值', () => {
    const custom = new Weather({
      ...cycle,
      keyframes: [
        { time: 10, state: { rain: 0 } },
        { time: 20, state: { rain: 1, wind: [2, 0, 0] } },
      ],
    });
    expect(custom.sample(15).rain).toBeCloseTo(0.5);
    expect(custom.sample(55).rain).toBeCloseTo(1 - 35 / 80);
    expect(custom.sample(15).wind).toEqual([2, 0, 0]);
    expect(custom.sample(15).fogHeight).toBe(cycle.base.fogHeight);
  });
});
