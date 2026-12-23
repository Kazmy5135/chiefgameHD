import { describe, expect, it } from 'vitest';
import { cloudLayerAt } from '../src/engine/render/sky/cloudLayer.ts';
import { Weather, weatherCycleSchema } from '../src/engine/weather/weather.ts';
import { readContent } from '../tools/lib/content.ts';

const cycle = readContent().load('weather/scald_cycle', weatherCycleSchema);

function layerAt(phase: number, time = phase): Record<string, number & number[]> {
  const weather = new Weather(cycle);
  weather.state = weather.sample(phase);
  return cloudLayerAt(weather, time) as Record<string, number & number[]>;
}

describe('云层', () => {
  it('晴天有云缝，暴雨时合上、压低、变暗', () => {
    const [dry, storm] = [layerAt(40), layerAt(76)];
    expect(dry.gap).toBe(1);
    expect(storm.gap).toBe(0);
    expect(storm.base).toBeLessThan(dry.base);
    expect(Math.max(...storm.gapLight)).toBeLessThan(Math.max(...dry.gapLight));
  });

  it('天气过渡时没有跳变', () => {
    for (let phase = 0; phase < cycle.period; phase += 0.5) {
      const [before, after] = [layerAt(phase), layerAt(phase + 0.5)];
      expect(Math.abs(after.base - before.base)).toBeLessThan(20);
      expect(Math.abs(after.gap - before.gap)).toBeLessThan(0.2);
    }
  });

  it('云按风速飘，云缝的方向是单位向量', () => {
    const [x, z] = cycle.clouds.drift;
    const layer = layerAt(40, 10);
    expect(layer.drift).toEqual([x * 10, z * 10]);
    expect(Math.hypot(...layer.gapDirection)).toBeCloseTo(1);
  });
});
