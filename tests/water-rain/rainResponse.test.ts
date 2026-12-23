import { describe, expect, it } from 'vitest';
import { RainResponse } from '../../src/plugins/water-rain/state/rainResponse.ts';

/** 每 90 秒里第 5–30 秒下雨。 */
const rainAt = (phase: number): number => (phase >= 5 && phase < 30 ? 1 : 0);
const PERIOD = 90;

describe('RainResponse', () => {
  const puddles = new RainResponse(rainAt, PERIOD, { rise: 6, fall: 22 });

  it('首尾相接，任意时刻都落在 0–1', () => {
    expect(puddles.at(PERIOD)).toBeCloseTo(puddles.at(0), 5);
    for (let phase = 0; phase <= PERIOD; phase += 0.37) {
      expect(puddles.at(phase)).toBeGreaterThanOrEqual(0);
      expect(puddles.at(phase)).toBeLessThanOrEqual(1);
    }
  });

  it('下雨时一直涨，停雨后一直退，按指数退', () => {
    for (let phase = 6; phase < 30; phase++) expect(puddles.at(phase)).toBeGreaterThan(puddles.at(phase - 1));
    for (let phase = 31; phase < 90; phase++) expect(puddles.at(phase)).toBeLessThan(puddles.at(phase - 1));
    expect(puddles.at(52) / puddles.at(30)).toBeCloseTo(Math.exp(-1), 2);
  });

  it('退得慢的留得久：水渍比檐口滴水留得长', () => {
    const runoff = new RainResponse(rainAt, PERIOD, { rise: 2.2, fall: 7 });
    const stains = new RainResponse(rainAt, PERIOD, { rise: 4, fall: 38 });
    expect(runoff.at(29)).toBeGreaterThan(0.99);
    expect(runoff.at(60)).toBeLessThan(0.02);
    expect(stains.at(60)).toBeGreaterThan(0.4);
  });

  it('从不下雨就一直是干的', () => {
    expect(new RainResponse(() => 0, PERIOD, { rise: 6, fall: 22 }).at(40)).toBe(0);
  });
});
