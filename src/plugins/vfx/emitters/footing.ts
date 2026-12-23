import { defineComponent, findGround, type Levels, type World } from '#engine';
import { vec3 } from 'wgpu-matrix';
import { z } from 'zod';

/** 脚下是什么：决定砸上去飞起来的是木屑、铁花、碎石、泥，还是水。 */
export const FOOTINGS = ['wood', 'metal', 'stone', 'mud', 'water'] as const;
export type FootingKind = (typeof FOOTINGS)[number];

/** 和 Walkable 挂在同一个实体上，说明这块能站的面是什么做的；不挂就是木板。 */
export const Footing = defineComponent(
  'Footing',
  z.strictObject({ material: z.enum(FOOTINGS).default('wood') }),
);

/** 贴着面喷会一出来就碰到自己，抬高一点，米。 */
const CLEARANCE = 0.03;
/** 能站的面低于水面这么多，砸上去先碰到的是水，米。 */
const SUBMERGED = -0.02;

export interface FootingPoint {
  readonly material: FootingKind;
  /** 立在那一点上，+Y 朝面外。 */
  readonly matrix: Float32Array;
}

/** 某点脚下的面。站的地方淹在水里就是水面；下面没有能站的，有水是水面，没水是最低处的泥地。 */
export function footingUnder(world: World, position: readonly number[], levels: Levels): FootingPoint {
  const [x, , z] = position;
  const ground = findGround(world, position);
  if (levels.hasWater && (!ground || ground.height < levels.water + SUBMERGED)) {
    return { material: 'water', matrix: standing(x, levels.water, z, [0, 1, 0]) };
  }
  if (!ground) {
    return { material: 'mud', matrix: standing(x, levels.lowestGround, z, [0, 1, 0]) };
  }
  const material = world.get(ground.entity, Footing)?.material ?? 'wood';
  return { material, matrix: standing(x, ground.height, z, ground.normal) };
}

function standing(x: number, height: number, z: number, normal: ArrayLike<number>): Float32Array {
  const up = [normal[0], normal[1], normal[2]];
  const right = vec3.normalize(vec3.cross(up, [0, 0, 1]));
  const forward = vec3.cross(right, up);
  const [ox, oy, oz] = up.map((value) => value * CLEARANCE);
  return new Float32Array([...right, 0, ...up, 0, ...forward, 0, x + ox, height + oy, z + oz, 1]);
}
