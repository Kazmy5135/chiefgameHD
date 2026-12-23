import { describe, expect, it } from 'vitest';
import { FIXED_STEP, Random } from '#engine';
import { FLAT_GROUND } from '../../src/plugins/creatures/creature/ground.ts';
import { quat, vec3, type Vec3 } from '../../src/plugins/creatures/math/vector.ts';
import { BodySway } from '../../src/plugins/creatures/modules/bodySway.ts';
import { Gait } from '../../src/plugins/creatures/modules/gait.ts';
import { gaitSchema } from '../../src/plugins/creatures/modules/gaitSchema.ts';

const FLAT = { ground: FLAT_GROUND, solids: [] };
const FEET = [
  { id: 'fl', rest: [1, 0, 1], phase: 0 },
  { id: 'bl', rest: [1, 0, -1], phase: 0.75 },
  { id: 'fr', rest: [-1, 0, 1], phase: 0.5 },
  { id: 'br', rest: [-1, 0, -1], phase: 0.25 },
] as const;

const BASE = {
  topSpeed: 2,
  period: [4, 4],
  duty: [0.86, 0.86],
  lift: [0.2, 0.2],
  settle: 0.1,
  stretch: 3,
  jitter: { time: 0, place: 0 },
};

interface Options {
  readonly speed?: number;
  readonly gait?: object;
  readonly brace?: number;
}

/** 往前走一阵。返回左前脚最后一次离地那一刻身体的横移和侧倾，以及脚一步最多跨了多远。 */
function walk({ speed = 0.6, gait: extra, brace = 0 }: Options): { x: number; roll: number; stride: number } {
  const config = gaitSchema.parse({ ...BASE, ...extra });
  const gait = new Gait(FEET, config, new Random(3));
  const sway = new BodySway({
    frequency: 1.5,
    damping: 0.9,
    footfall: 0,
    shift: 0.5,
    tilt: 0,
    brace,
    lean: 0,
  });
  const root = {
    position: [0, 0, 0] as Vec3,
    rotation: quat.identity(),
    velocity: [0, 0, speed],
    yawRate: 0,
  };
  gait.reset(root, 1, FLAT_GROUND);
  const result = { x: 0, roll: 0, stride: 0 };
  let swinging = true;
  let from: Vec3 | undefined;
  for (let i = 0; i < 60 * 16; i++) {
    root.position[2] += speed * FIXED_STEP;
    sway.update(root, gait.feet, gait.update(root, 1, FLAT, FIXED_STEP), FIXED_STEP);
    const [foot] = gait.feet;
    const lifted = foot.swing !== undefined;
    if (lifted && !swinging) {
      [result.x, , , , result.roll] = sway.offsets;
      from = [...foot.position];
    }
    if (!lifted && swinging && from) {
      result.stride = Math.max(result.stride, vec3.distance(foot.position, from));
    }
    swinging = lifted;
  }
  return result;
}

describe('步态的可选项', () => {
  it('锁住以后不再起脚，迈到一半的照常落下', () => {
    const config = gaitSchema.parse(BASE);
    const gait = new Gait(FEET, config, new Random(3));
    const root = {
      position: [0, 0, 0] as Vec3,
      rotation: quat.identity(),
      velocity: [0, 0, 0.6],
      yawRate: 0,
    };
    gait.reset(root, 1, FLAT_GROUND);
    const step = (locked: boolean): void => {
      root.position[2] += root.velocity[2] * FIXED_STEP;
      gait.update(root, 1, FLAT, FIXED_STEP, locked);
    };
    while (!gait.feet.some(({ swing }) => swing)) step(false);
    for (let i = 0; i < 60; i++) step(true);
    expect(gait.feet.every(({ swing }) => !swing)).toBe(true);
    const planted = gait.feet.map(({ position }) => [...position]);
    for (let i = 0; i < 300; i++) step(true);
    expect(gait.feet.map(({ position }) => position)).toEqual(planted);
  });

  it('写了 anticipate，脚离地时重心已经在对侧；不写就还没动', () => {
    const ready = -walk({ gait: { anticipate: 0.6 } }).x;
    expect(ready).toBeGreaterThan(0.08);
    expect(ready).toBeGreaterThan(-walk({}).x + 0.05);
  });

  it('写了 brace，左脚离地时身体已经往右歪', () => {
    const gait = { anticipate: 0.6 };
    expect(walk({ gait }).roll).toBeCloseTo(0);
    expect(walk({ gait, brace: 4 }).roll).toBeGreaterThan(0.3);
  });

  it('写了 stride，走快了加快步子，不把步子迈大；慢走时不起作用', () => {
    expect(walk({ speed: 1.2 }).stride).toBeGreaterThan(4);
    expect(walk({ speed: 1.2, gait: { stride: 2 } }).stride).toBeLessThan(2.3);
    expect(walk({ speed: 0.4, gait: { stride: 2 } })).toEqual(walk({ speed: 0.4 }));
  });
});
