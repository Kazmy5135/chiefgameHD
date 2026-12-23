import { mat4 } from 'wgpu-matrix';
import { describe, expect, it } from 'vitest';
import {
  ContentLibrary,
  Emitter,
  Light,
  Walkable,
  World,
  WorldMatrix,
  type Entity,
  type SystemContext,
} from '../../../src/engine/index.ts';
import { EffectLibrary } from '../../../src/plugins/vfx/effects/effectLibrary.ts';
import { emissionSchema } from '../../../src/plugins/vfx/effects/schema.ts';
import { EmissionClock } from '../../../src/plugins/vfx/emitters/emissionClock.ts';
import { Footing, footingUnder } from '../../../src/plugins/vfx/emitters/footing.ts';
import { createEffectLightSystem } from '../../../src/plugins/vfx/lights/effectLights.ts';

const SPLASH = {
  layers: [
    {
      name: 'drops',
      emission: { rate: 80, life: [1, 2], speed: [2, 4], bursts: [{ time: 0.5, count: 10 }] },
      motion: { gravity: 1, drag: 0.4 },
      appearance: { kind: 'liquid', size: [0.1, 0.2], color: [0.5, 0.5, 0.5], roughness: 0.1, streak: 0.05 },
    },
  ],
  lights: [{ color: [1, 0.5, 0.1], intensity: 10, range: 4, rise: 0, fall: 0.2, duration: 1 }],
};

function library(variantOf: object): EffectLibrary {
  const files: [string, unknown][] = [
    ['effects/splash', SPLASH],
    ['effects/large', { variantOf: { effect: 'effects/splash', ...variantOf } }],
  ];
  return new EffectLibrary(new ContentLibrary(new Map(files)));
}

describe('变体', () => {
  it('放大四倍，时间两倍，重力看着不变', () => {
    const [{ emission, motion, appearance }] = library({ scale: 4 }).effect('effects/large').layers;
    expect(emission).toMatchObject({ rate: 40, life: [2, 4], speed: [4, 8] });
    expect(emission.bursts).toEqual([{ time: 1, count: 10 }]);
    expect(motion).toMatchObject({ gravity: 1, drag: 0.2 });
    expect(appearance).toMatchObject({ size: [0.4, 0.8], streak: 0.1 });
  });

  it('数量、颜色和灯一起变', () => {
    const { layers, lights } = library({ scale: 2, time: 1, amount: 0.5, tint: [1, 0.5, 0] }).effect(
      'effects/large',
    );
    expect(layers[0].emission.rate).toBe(40);
    expect(layers[0].appearance).toMatchObject({ color: [0.5, 0.25, 0] });
    expect(lights[0]).toMatchObject({ intensity: 40, range: 8, color: [1, 0.25, 0] });
  });
});

it('喷得弱时按 throttle 收力气', () => {
  const vigor = (throttle: number, rate: number): number =>
    new EmissionClock(emissionSchema.parse({ rate: 10, life: 1, throttle }), 1, 1).step(1 / 60, rate, {
      steam: 0,
      rain: 0,
      wetness: 0,
    } as SystemContext['weather']['state']).vigor;
  expect(vigor(0.5, 0.4) / vigor(0.5, 1)).toBeCloseTo(0.7);
  expect(vigor(0, 0.4)).toBe(vigor(0, 1));
});

describe('脚下的材质', () => {
  const world = new World();
  const block = (x: number, height: number): Entity => {
    const entity = world.create();
    const current = mat4.translation([x, height, 0]);
    world.set(entity, WorldMatrix, { current, previous: current, motion: 'still' });
    world.set(entity, Walkable, { size: [2, 0.2, 2] });
    return entity;
  };
  block(0, 0.9);
  world.set(block(10, 0.9), Footing, { material: 'stone' });
  block(20, -2);
  const flooded = { hasWater: true, water: 0, lowestGround: -5 };
  const dry = { hasWater: false, water: -1e4, lowestGround: -5 };
  const under = (x: number, levels = flooded): string => footingUnder(world, [x, 1.2, 0], levels).material;

  it('没写是木板，写了照写的，淹着的是水，空的也是水', () => {
    expect([under(0), under(10), under(20), under(50)]).toEqual(['wood', 'stone', 'water', 'water']);
  });

  it('没水的场景：低处照样是木板，空的落在最低的地上', () => {
    expect([under(20, dry), under(50, dry)]).toEqual(['wood', 'mud']);
    expect(footingUnder(world, [50, 1.2, 0], dry).matrix[13]).toBeCloseTo(-5, 1);
  });
});

it('特效的灯喷时亮，到点或停了就灭', () => {
  const world = new World();
  const nozzle = world.create();
  const spawned: Entity[] = [];
  const system = createEffectLightSystem(library({}), () => {
    spawned.push(world.create());
    return spawned[0];
  });
  const emit = (active: boolean): number => {
    world.set(nozzle, Emitter, { effect: 'effects/splash', rate: 1, active });
    system.update({ world, dt: 0.4 } as SystemContext);
    return spawned.length > 0 ? world.require(spawned[0], Light).intensity : 0;
  };
  expect(emit(false)).toBe(0);
  expect(spawned).toHaveLength(0);
  expect(emit(true)).toBe(10);
  emit(true);
  const faded = emit(true);
  expect(faded).toBeLessThan(5);
  for (let i = 0; i < 5; i++) emit(false);
  expect(emit(false)).toBe(0);
  expect(spawned).toHaveLength(1);
});
