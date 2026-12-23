import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Weather, weatherCycleSchema } from '../../src/engine/weather/weather.ts';
import { rainProfileSchema } from '../../src/plugins/water-rain/config/rainProfile.ts';
import { Omen } from '../../src/plugins/water-rain/state/omen.ts';
import { rainFrontAt } from '../../src/plugins/water-rain/state/rainFront.ts';

const read = (path: string): unknown => JSON.parse(readFileSync(`content/${path}.json`, 'utf8'));
const weather = new Weather(weatherCycleSchema.parse(read('weather/scald_cycle')));
const { wall, omen } = rainProfileSchema.parse(read('rain/black_rain'));

describe('雨墙', () => {
  it('从桥那边扫到闸门，墙后大雨、墙前还是零星雨点', () => {
    const early = rainFrontAt(weather, 65.3, wall);
    const late = rainFrontAt(weather, 66.7, wall);
    expect(early.behind).toBe(1);
    expect(early.ahead).toBeCloseTo(wall.threshold);
    expect(early.reached).toBeLessThan(0);
    expect(late.reached).toBeGreaterThan(early.reached);
  });

  it('墙来之前、下匀之后、雨停之后全场一样', () => {
    for (const time of [63, 76, 0.5, 30]) {
      const { ahead, behind } = rainFrontAt(weather, time, wall);
      expect(ahead).toBe(behind);
      expect(behind).toBeCloseTo(weather.sample(time).rain);
    }
  });
});

describe('雨前的泥泡', () => {
  const unrest = new Omen(weather, omen);

  it('晴天和雨里没有，雨前十来秒开始，雨点落下时还在', () => {
    expect(unrest.at(30)).toBe(0);
    expect(unrest.at(45)).toBe(0);
    expect(unrest.at(55)).toBe(1);
    expect(unrest.at(62)).toBeGreaterThan(0.5);
    expect(unrest.at(76)).toBe(0);
    expect(unrest.at(2)).toBe(0);
  });
});
