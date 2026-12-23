import { expect, it } from 'vitest';
import { levelsAt, waterDepthAt } from '../src/engine/scene/levels.ts';
import { Weather, weatherCycleSchema } from '../src/engine/weather/weather.ts';
import { readContent } from '../tools/lib/content.ts';

const weather = new Weather(readContent().load('weather/scald_cycle', weatherCycleSchema));
const storm = weather.sample(76);

it('水面是场景平时的高度加上天气涨的', () => {
  expect(levelsAt({ water: 12, lowestGround: 9 }, weather.sample(30)).water).toBe(12);
  expect(levelsAt({ water: 12, lowestGround: 9 }, storm).water).toBeCloseTo(12.15);
});

it('水涨了，原来露着的地方也没进水里', () => {
  const levels = levelsAt({ water: 0, lowestGround: -0.6 }, storm);
  const depths = [-0.12, 0.1, 0.5].map((y) => waterDepthAt(levels, y));
  expect(depths).toEqual([expect.closeTo(0.27), expect.closeTo(0.05), 0]);
});

it('没有水的场景，再低的谷底、再大的雨也不算蹚水', () => {
  const levels = levelsAt({ lowestGround: -80 }, storm);
  expect(levels.hasWater).toBe(false);
  expect(waterDepthAt(levels, -80)).toBe(0);
});
