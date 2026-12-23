import { expect, it } from 'vitest';
import { describeWeather, rainOutline } from '../../src/app/ui/forecast.ts';
import { Weather, weatherCycleSchema } from '../../src/engine/weather/weather.ts';
import { readContent } from '../../tools/lib/content.ts';

const weather = new Weather(readContent().load('weather/scald_cycle', weatherCycleSchema));

it('说清现在下不下、还有多久变', () => {
  expect(describeWeather(weather, 30)).toMatch(/^停雨，3\d 秒后下$/);
  expect(describeWeather(weather, 76)).toMatch(/^黑雨，1\d 秒后停$/);
});

it('雨强的轮廓从左到右填满整条，雨越大越高', () => {
  const heights = [...rainOutline(weather, 900, 100).matchAll(/L([\d.]+) ([\d.]+)/g)].map(([, x, y]) => [
    Number(x),
    Number(y),
  ]);
  const heightAt = (second: number): number => heights.find(([x]) => x >= second * 10)![1];
  expect(heightAt(30)).toBe(100);
  expect(heightAt(75)).toBe(0);
});
