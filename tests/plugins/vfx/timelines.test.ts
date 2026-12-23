import { describe, expect, it } from 'vitest';
import { Light, Weather, World } from '../../../src/engine/index.ts';
import { LensEffect, LensTimeline } from '../../../src/plugins/vfx/lens/lensEffect.ts';
import { createDyingLightSystem, DyingLight } from '../../../src/plugins/vfx/lights/dyingLight.ts';
import { AirTravel } from '../../../src/plugins/vfx/fog/airTravel.ts';
import { LEVELS } from '../../calmLevels.ts';

it('风停了雾就停在原地，不会跳', () => {
  const air = new AirTravel();
  air.advance([2, 0, 0], 1);
  expect(air.advance([0, 0, 0], 1)).toEqual([2, 0, 0]);
});

describe('镜头效果', () => {
  it('播完为 1；重新开启从头来', () => {
    const world = new World();
    const entity = world.create();
    const timeline = new LensTimeline();
    const effect = { look: 'ink' as const, active: true, duration: 2 };
    world.set(entity, LensEffect, effect);
    expect(timeline.advance(world, 1)).toEqual({ ink: 0.5, scald: 1 });
    expect(timeline.advance(world, 5).ink).toBe(1);
    world.set(entity, LensEffect, { ...effect, active: false });
    expect(timeline.advance(world, 1).ink).toBe(1);
    world.set(entity, LensEffect, effect);
    expect(timeline.advance(world, 0.5).ink).toBe(0.25);
  });
});

describe('光灭掉', () => {
  const world = new World();
  const system = createDyingLightSystem();
  const entity = world.create();
  const light = Light.schema.parse({ kind: 'point', color: [1, 0.6, 0.2], intensity: 40, range: 8 });
  world.set(entity, Light, light);
  const step = (active: boolean, dt: number): typeof light => {
    world.set(entity, DyingLight, { active, duration: 1 });
    system.update({ world, dt, time: 0, levels: LEVELS, alpha: 0, weather: undefined as unknown as Weather });
    return world.require(entity, Light);
  };

  it('先缩小、颜色不变，再变红，最后没有', () => {
    const shrunk = step(true, 0.35);
    expect(shrunk.range).toBeLessThan(light.range * 0.7);
    expect(shrunk.color).toEqual(light.color);
    const red = step(true, 0.42);
    expect(red.color[1]).toBeLessThan(0.2);
    expect(red.intensity).toBeGreaterThan(0);
    expect(step(true, 0.3).intensity).toBe(0);
  });

  it('关掉就恢复原样', () => {
    expect(step(false, 0.1)).toEqual(light);
  });
});
