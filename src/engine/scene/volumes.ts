import { mat4, vec3, type Mat4 } from 'wgpu-matrix';
import type { Entity, World } from '../ecs/world.ts';
import { Shelter, Solid, Walkable, WorldMatrix } from './components.ts';

type Point = ArrayLike<number>;

export interface GroundHit {
  /** 踩着的那块 Walkable，要知道脚下是什么料就查它身上的组件。 */
  readonly entity: Entity;
  readonly height: number;
  /** 朝上的单位法线。 */
  readonly normal: Float32Array;
}

/** 脚底能跨上的台阶高度，米。 */
const STEP_HEIGHT = 0.65;

/**
 * 某点正下方的可站立面：不高于脚底加 stepHeight 的最高一块。没有就是 undefined，下面只有水。
 * 站在栈道下面时，头顶的栈道不算。
 */
export function findGround(world: World, position: Point, stepHeight = STEP_HEIGHT): GroundHit | undefined {
  let best: GroundHit | undefined;
  for (const [entity, { size }, { current }] of world.query(Walkable, WorldMatrix)) {
    if (!isNearby(current, size, position)) continue;
    const top = topOf(current, size, position);
    if (top && top.height <= position[1] + stepHeight && top.height > (best?.height ?? -Infinity))
      best = { entity, ...top };
  }
  return best;
}

/** 某点在不在能躲雨的盒子里。 */
export function isSheltered(world: World, position: Point): boolean {
  return isInsideAny(world, Shelter, position);
}

/** 某点在不在走不进去的盒子里。 */
export function isSolid(world: World, position: Point): boolean {
  return isInsideAny(world, Solid, position);
}

function isInsideAny(world: World, box: typeof Shelter | typeof Solid, position: Point): boolean {
  for (const [, { size }, { current }] of world.query(box, WorldMatrix)) {
    if (!isNearby(current, size, position)) continue;
    const local = vec3.transformMat4(asVector(position), mat4.inverse(current));
    if (size.every((length, axis) => Math.abs(local[axis]) <= length / 2)) return true;
  }
  return false;
}

/** 先按水平距离粗筛，省掉大部分矩阵求逆。 */
function isNearby(matrix: Mat4, size: Point, position: Point): boolean {
  const reach = (Math.hypot(size[0], size[1], size[2]) / 2) * Math.max(...mat4.getScaling(matrix));
  return Math.hypot(matrix[12] - position[0], matrix[14] - position[2]) <= reach;
}

/** 过这一点的竖线从盒子哪里穿出去。盒子可以是斜的，坡道就是转过角度的盒子。 */
function topOf(matrix: Mat4, size: Point, position: Point): Omit<GroundHit, 'entity'> | undefined {
  const inverse = mat4.inverse(matrix);
  const origin = vec3.transformMat4(asVector(position), inverse);
  const up = vec3.transformMat4Upper3x3([0, 1, 0], inverse);
  let [enter, exit, exitAxis] = [-Infinity, Infinity, 1];
  for (let axis = 0; axis < 3; axis++) {
    const half = size[axis] / 2;
    if (Math.abs(up[axis]) < 1e-6) {
      if (Math.abs(origin[axis]) > half) return undefined;
      continue;
    }
    const far = (Math.sign(up[axis]) * half - origin[axis]) / up[axis];
    enter = Math.max(enter, far - (2 * half) / Math.abs(up[axis]));
    if (far < exit) [exit, exitAxis] = [far, axis];
  }
  if (enter > exit) return undefined;
  // 法线用逆转置变换：逆矩阵的第 exitAxis 行
  const row = [inverse[exitAxis], inverse[exitAxis + 4], inverse[exitAxis + 8]];
  const normal = vec3.normalize(vec3.mulScalar(row, Math.sign(up[exitAxis]))) as Float32Array;
  return { height: position[1] + exit, normal };
}

function asVector(point: Point): [number, number, number] {
  return [point[0], point[1], point[2]];
}
