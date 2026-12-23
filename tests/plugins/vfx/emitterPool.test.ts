import { expect, it } from 'vitest';
import { Emitter, WorldMatrix } from '../../../src/engine/index.ts';
import { createWorldMatrix } from '../../../src/engine/scene/components.ts';
import { World } from '../../../src/engine/ecs/world.ts';
import { Weather, weatherCycleSchema } from '../../../src/engine/weather/weather.ts';
import { EffectLibrary } from '../../../src/plugins/vfx/effects/effectLibrary.ts';
import { EmitterPool } from '../../../src/plugins/vfx/emitters/emitterPool.ts';
import { readContent } from '../../../tools/lib/content.ts';

it('天气跳到别的时刻才空跑重算，快走一点不算', () => {
  const content = readContent();
  const library = new EffectLibrary(content);
  const effect = 'effects/chimney_steam';
  const world = new World();
  const entity = world.create();
  world.set(entity, Emitter, { effect, rate: 1, active: true });
  world.set(entity, WorldMatrix, createWorldMatrix());
  const weather = new Weather(content.load('weather/scald_cycle', weatherCycleSchema));
  const pool = new EmitterPool(library, 1 << 16, 1);
  const levels = { water: 0, hasWater: false } as never;
  const skip = (seconds: number): number => {
    weather.offset += seconds;
    return pool.sync({ world, weather, levels, dt: 1 / 60 });
  };
  expect(skip(0), '刚出现').toBeGreaterThan(0);
  expect(skip(0)).toBe(0);
  expect(skip(0.14)).toBe(0);
  expect(skip(20)).toBeGreaterThan(0);
});
