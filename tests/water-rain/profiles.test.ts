import { describe, expect, it } from 'vitest';
import { World } from '../../src/engine/ecs/world.ts';
import { sceneConfig } from '../../src/engine/scene/sceneConfig.ts';
import { weatherCycleSchema } from '../../src/engine/weather/weather.ts';
import { Rain } from '../../src/plugins/water-rain/components.ts';
import { rainProfileSchema } from '../../src/plugins/water-rain/config/rainProfile.ts';
import { waterProfileSchema } from '../../src/plugins/water-rain/config/waterProfile.ts';
import { WaterScene } from '../../src/plugins/water-rain/water/waterScene.ts';
import { readContent } from '../../tools/lib/content.ts';

const content = readContent();

describe('水和雨的配置', () => {
  it.each(content.list('water/'))('%s 合格', (file) => {
    expect(() => content.load(file, waterProfileSchema)).not.toThrow();
  });

  it.each(content.list('rain/'))('%s 合格', (file) => {
    expect(() => content.load(file, rainProfileSchema)).not.toThrow();
  });

  it.each(content.list('scenes/'))('%s 的天气会下雨，就选了一份雨', (file) => {
    const { weather, entities } = content.load(file, sceneConfig);
    const { base, keyframes } = content.load(weather, weatherCycleSchema);
    const isRainy = [base, ...keyframes.map(({ state }) => state)].some(({ rain }) => (rain ?? 0) > 0);
    if (isRainy) expect(entities.some(({ components }) => 'Rain' in components)).toBe(true);
  });

  it('场景选哪份雨就用哪份，没选就不下，选两份会报错', () => {
    const world = new World();
    const scene = new WaterScene(world, content);
    expect(scene.rain.wet.standing).toBe(0);
    world.set(world.create(), Rain, { profile: 'rain/black_rain' });
    expect(scene.rain.wet.standing).toBeGreaterThan(0);
    world.set(world.create(), Rain, { profile: 'rain/none' });
    expect(() => scene.rain).toThrow('只能有一个 Rain');
  });

  it('多写、写反的字段会被指出来', () => {
    const water = content.peek('water/scald_marsh') as Record<string, object>;
    expect(waterProfileSchema.safeParse({ ...water, colour: 1 }).success).toBe(false);
    const reversed = { ...water, swell: { ...water.swell, wavelength: [3, 0.2] } };
    expect(waterProfileSchema.safeParse(reversed).success).toBe(false);
  });
});
