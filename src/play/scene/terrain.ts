import {
  type Entity,
  findGround,
  isSheltered,
  type Levels,
  Shelter,
  Solid,
  waterDepthAt,
  type World,
  WorldMatrix,
} from '#engine';
import { mat4 } from 'wgpu-matrix';
import type { Surface } from '#game';
import { Footing } from '../../plugins/vfx/emitters/footing.ts';
import { add, clamp, type ReadonlyVec3, scale, sub, type Vec3 } from '../math.ts';

/** 台面 0.5 到水下路 -0.12 差 0.62，要跨得上去。 */
const STEP_HEIGHT = 0.65;
/** 从脚往上在这几个高度查有没有顶到东西；矮于第一个的跨过去。 */
const PROBES = [0.45, 1, 1.5];
/** 屋檐盒子的上沿当屋顶，这么厚。 */
const ROOF_THICKNESS = 0.3;
/** 平着看两边都不到这么宽的是柱子：镜头不为它拉近，画面里把它透掉。 */
const POST_WIDTH = 1.25;
/** 贴着墙时镜头离墙至少这么远，再近会切进墙里。 */
const CLOSE_MARGIN = 0.12;

/** 一个不动的盒子。 */
interface Obstacle {
  readonly entity: Entity;
  readonly half: ReadonlyVec3;
  readonly world: Float32Array;
  readonly inverse: Float32Array;
  readonly center: ReadonlyVec3;
  readonly reach: number;
  readonly isPost: boolean;
}

export interface Footprint {
  readonly height: number;
  readonly surface: Surface;
}

/** 走路、挡镜头要问场景的事。墙和屋顶不动，载入时读一次。 */
export class Terrain {
  /** 现在的水面，每步更新。 */
  levels: Levels;
  private readonly world: World;
  private solids: readonly Obstacle[];
  private readonly roofs: readonly Obstacle[];

  constructor(world: World, levels: Levels) {
    this.world = world;
    this.levels = levels;
    this.solids = [...world.query(Solid, WorldMatrix)].map(([entity, { size }, { current }]) =>
      obstacle(entity, size, current),
    );
    this.roofs = [...world.query(Shelter, WorldMatrix)].map(([entity, { size }, { current }]) => {
      const lift = mat4.translation([0, size[1] / 2 + ROOF_THICKNESS / 2, 0]);
      return obstacle(entity, [size[0], ROOF_THICKNESS, size[2]], mat4.multiply(current, lift));
    });
  }

  /** 这个实体不挡路了，比如门开了。 */
  forget(entity: Entity): void {
    this.solids = this.solids.filter((solid) => solid.entity !== entity);
  }

  /** 脚下能站的地方；没有就是深水。 */
  groundAt([x, y, z]: ReadonlyVec3): Footprint | undefined {
    const hit = findGround(this.world, [x, y, z], STEP_HEIGHT);
    if (!hit) return undefined;
    const isUnderwater = this.depthAt(hit.height) > 0.02;
    const material = this.world.get(hit.entity, Footing)?.material ?? 'wood';
    return { height: hit.height, surface: isUnderwater ? 'water' : material };
  }

  /** 高度 y 的地方水有多深。 */
  depthAt(y: number): number {
    return waterDepthAt(this.levels, y);
  }

  /** 头顶有没有遮的。 */
  isSheltered([x, y, z]: ReadonlyVec3): boolean {
    return isSheltered(this.world, [x, y + 1.2, z]);
  }

  /** 把站在 feet 的人从墙和柱子里推出来，返回推完的位置。 */
  pushOut(feet: ReadonlyVec3, radius: number): Vec3 {
    const moved: Vec3 = [...feet];
    for (const solid of this.solids) {
      if (Math.hypot(moved[0] - solid.center[0], moved[2] - solid.center[2]) > solid.reach + radius) continue;
      for (const probe of PROBES) {
        const push = pushFrom(solid, [moved[0], moved[1] + probe, moved[2]], radius);
        if (push) [moved[0], moved[2]] = [moved[0] + push[0], moved[2] + push[1]];
      }
    }
    return moved;
  }

  isBlocked(feet: ReadonlyVec3, radius: number): boolean {
    const [x, , z] = this.pushOut(feet, radius);
    return Math.hypot(x - feet[0], z - feet[2]) > 1e-3;
  }

  /**
   * 从 from 看向 to，走到几成会碰到墙或屋顶；一路没有就是 1。margin 是离开多远。柱子不算。
   * 起点已经挨得比 margin 还近时（贴着墙站），改按 CLOSE_MARGIN 查，不然会当没有这面墙，一路穿过去。
   */
  clearShare(from: ReadonlyVec3, to: ReadonlyVec3, margin: number): number {
    const share = (one: Obstacle): number => {
      if (one.isPost) return 1;
      const kept = entry(one, from, to, margin);
      return kept < 1 ? kept : entry(one, from, to, Math.min(margin, CLOSE_MARGIN));
    };
    return Math.min(1, ...this.solids.map(share), ...this.roofs.map(share));
  }

  /** 从 from 往 direction 看，range 米内先碰到哪面墙。 */
  wallAhead(from: ReadonlyVec3, direction: ReadonlyVec3, range: number): Vec3 | undefined {
    const to = add(from, scale(direction, range));
    const share = Math.min(1, ...this.solids.map((solid) => entry(solid, from, to, 0)));
    return share < 1 ? add(from, scale(sub(to, from), share)) : undefined;
  }
}

function obstacle(entity: Entity, size: ReadonlyVec3, world: Float32Array): Obstacle {
  return {
    entity,
    half: scale(size, 0.5),
    world,
    inverse: mat4.inverse(world) as Float32Array,
    center: [world[12], world[13], world[14]],
    reach: Math.hypot(...size) / 2,
    isPost: Math.max(size[0], size[2]) < POST_WIDTH,
  };
}

function transform(m: Float32Array, [x, y, z]: ReadonlyVec3): Vec3 {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],
    m[1] * x + m[5] * y + m[9] * z + m[13],
    m[2] * x + m[6] * y + m[10] * z + m[14],
  ];
}

/** 半径 radius 的球插进盒子里时，水平要推多少。 */
function pushFrom(
  { half, inverse, world }: Obstacle,
  point: ReadonlyVec3,
  radius: number,
): [number, number] | undefined {
  const local = transform(inverse, point);
  const nearest = local.map((value, axis) => clamp(value, -half[axis], half[axis])) as Vec3;
  const offset = sub(local, nearest);
  const gap = Math.hypot(...offset);
  if (gap >= radius) return undefined;
  if (gap > 1e-5) {
    const [x, , z] = sub(transform(world, add(nearest, scale(offset, radius / gap))), point);
    return [x, z];
  }
  // 中心已经在盒子里：从最近的那个侧面出去
  const [right, forward] = [half[0] - Math.abs(local[0]), half[2] - Math.abs(local[2])];
  const exit: Vec3 = [...local];
  if (right < forward) exit[0] = Math.sign(local[0] || 1) * (half[0] + radius);
  else exit[2] = Math.sign(local[2] || 1) * (half[2] + radius);
  const [x, , z] = sub(transform(world, exit), point);
  return [x, z];
}

/** 线段进盒子的地方占全长几成；没碰到是 1。起点就在（放大了的）盒子里的不算。 */
function entry({ half, inverse }: Obstacle, from: ReadonlyVec3, to: ReadonlyVec3, margin: number): number {
  const [a, b] = [transform(inverse, from), transform(inverse, to)];
  let [enter, exit] = [-Infinity, Infinity];
  for (let axis = 0; axis < 3; axis++) {
    const limit = half[axis] + margin;
    const travel = b[axis] - a[axis];
    if (Math.abs(travel) < 1e-9) {
      if (Math.abs(a[axis]) > limit) return 1;
      continue;
    }
    const [t1, t2] = [(-limit - a[axis]) / travel, (limit - a[axis]) / travel];
    enter = Math.max(enter, Math.min(t1, t2));
    exit = Math.min(exit, Math.max(t1, t2));
  }
  return enter <= exit && enter > 0 && enter < 1 ? enter : 1;
}
