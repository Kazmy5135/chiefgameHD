import { Walkable, type World, WorldMatrix } from '#engine';
import { mat4 } from 'wgpu-matrix';
import type { Ground, GroundPoint } from '../creature/ground.ts';
import { UP, type Vec3, vec3 } from '../math/vector.ts';

/** 怪物比人高大，一步能跨上这么高，米。 */
const STEP_HEIGHT = 1.2;
/** 把场景切成这么大的格子，每格记着碰得到它的台面，米。 */
const CELL = 4;
/** 竖线和盒子的面平行到这个程度，就当永远碰不到那一面。 */
const PARALLEL = 1e-6;

/** 一块能站的台面，查高度要用的都先算好。盒子可以是斜的，坡道就是转过角度的盒子。 */
interface Slab {
  /** 世界坐标换进盒子，逐轴的一行：前三个乘坐标，第四个是平移。 */
  readonly rows: readonly (readonly [number, number, number, number])[];
  readonly half: readonly number[];
  /** 从这一轴的面穿出去时，台面朝哪。 */
  readonly normals: readonly Vec3[];
}

/** 场景里能站的台面。台面都不动，载入时按格子排好；一步里要查几百次。 */
export class SceneGround implements Ground {
  private readonly cells = new Map<number, Slab[]>();
  private readonly lowest: number;

  /** 脚下没有台面的地方，算站在 lowest 这么高的地上。 */
  constructor(world: World, lowest: number) {
    this.lowest = lowest;
    for (const [, { size }, { current }] of world.query(Walkable, WorldMatrix)) {
      const reach = (Math.hypot(...size) / 2) * Math.max(...mat4.getScaling(current));
      this.file(slabOf(size, current), current[12], current[14], reach);
    }
  }

  project([x, y, z]: Readonly<Vec3>): GroundPoint {
    let height = -Infinity;
    let normal: Readonly<Vec3> = UP;
    for (const slab of this.cells.get(cellOf(x, z)) ?? []) {
      const axis = leave(slab, x, y, z);
      if (axis === undefined) continue;
      const top = y + distanceTo(slab, axis, x, y, z);
      if (top > y + STEP_HEIGHT || top <= height) continue;
      height = top;
      normal = slab.normals[axis];
    }
    return { position: [x, height === -Infinity ? this.lowest : height, z], normal };
  }

  private file(slab: Slab, x: number, z: number, reach: number): void {
    const first = (value: number): number => Math.floor((value - reach) / CELL);
    const last = (value: number): number => Math.floor((value + reach) / CELL);
    for (let i = first(x); i <= last(x); i++) {
      for (let j = first(z); j <= last(z); j++) {
        const key = keyOf(i, j);
        const filed = this.cells.get(key);
        if (filed) filed.push(slab);
        else this.cells.set(key, [slab]);
      }
    }
  }
}

function cellOf(x: number, z: number): number {
  return keyOf(Math.floor(x / CELL), Math.floor(z / CELL));
}

/** 两个方向的格子号并成一个数；场景远不到这么多格。 */
function keyOf(i: number, j: number): number {
  return i * 65536 + j;
}

function slabOf(size: readonly number[], placed: Float32Array): Slab {
  const inverse = mat4.inverse(placed);
  const rows = [0, 1, 2].map(
    (axis) => [inverse[axis], inverse[axis + 4], inverse[axis + 8], inverse[axis + 12]] as const,
  );
  return {
    rows,
    half: size.map((length) => length / 2),
    // 法线用逆转置变换：逆矩阵的这一行
    normals: rows.map(([x, y, z]) => vec3.scale(vec3.normalize([x, y, z]), Math.sign(y) || 1)),
  };
}

/** 从这一点往上走多远，从盒子这一轴的面穿出去。 */
function distanceTo({ rows, half }: Slab, axis: number, x: number, y: number, z: number): number {
  const [a, up, c, moved] = rows[axis];
  return (Math.sign(up) * half[axis] - (a * x + up * y + c * z + moved)) / up;
}

/** 过这一点的竖线从盒子哪一轴的面穿出去；没碰到盒子就没有。 */
function leave(slab: Slab, x: number, y: number, z: number): number | undefined {
  let enter = -Infinity;
  let exit = Infinity;
  let exitAxis: number | undefined;
  for (let axis = 0; axis < 3; axis++) {
    const [a, up, c, moved] = slab.rows[axis];
    const half = slab.half[axis];
    if (Math.abs(up) < PARALLEL) {
      if (Math.abs(a * x + up * y + c * z + moved) > half) return undefined;
      continue;
    }
    const far = distanceTo(slab, axis, x, y, z);
    enter = Math.max(enter, far - (2 * half) / Math.abs(up));
    if (far < exit) [exit, exitAxis] = [far, axis];
  }
  return enter > exit ? undefined : exitAxis;
}
