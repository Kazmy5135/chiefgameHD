import type { Vec3 } from '../math/vector.ts';
import type { Ground } from './ground.ts';
import type { Hold, Wall } from './holds.ts';

/** 怪物眼里的猎手。没有正式模型前由占位目标提供。 */
export interface Target {
  readonly id: string;
  /** 脚底。 */
  readonly position: Readonly<Vec3>;
  readonly velocity: Readonly<Vec3>;
  readonly radius: number;
  readonly height: number;
  /** 还剩几成血；不写是满的。 */
  readonly healthFraction?: number;
  /** 正滚着，打不着、抓不住。 */
  readonly isEvading?: boolean;
}

/** 一个盒子。min、max 是没转的时候的范围，yaw 再绕盒子中心的竖轴转，弧度。 */
export interface Box {
  readonly min: Readonly<Vec3>;
  readonly max: Readonly<Vec3>;
  readonly yaw?: number;
}

/** 能躲雨的盒子。 */
export type ShelterBox = Box;

/** 每一步从引擎或测试环境读进来的外部情况。怪物模拟只认这个，不直接碰引擎。 */
export interface Surroundings {
  /** 雨强，0–1。 */
  readonly rain: number;
  /** 还有多少秒下雨；正在下是 0。 */
  readonly rainIn: number;
  readonly ground: Ground;
  readonly shelters: readonly ShelterBox[];
  readonly targets: readonly Target[];
  /** 触腕能抓的地方；场景里没有吊着的怪就不用给。 */
  readonly holds?: readonly Hold[];
  /** 走不进去的盒子：桥墩、墙。断下来的肢体会撞在上面。 */
  readonly solids?: readonly Box[];
  /** 触腕不能插进去的面。 */
  readonly walls?: readonly Wall[];
}

/** 雨强超过它才算下雨。 */
export const RAIN_THRESHOLD = 0.15;

/** 世界里的一点，换到盒子没转的时候在哪。 */
export function intoBox(box: Box, point: Readonly<Vec3>): Vec3 {
  return spin(box, point, -(box.yaw ?? 0));
}

export function outOfBox(box: Box, point: Readonly<Vec3>): Vec3 {
  return spin(box, point, box.yaw ?? 0);
}

/** 绕盒子的竖轴转；每只怪每步要对着几十个盒子算，不建中间量。 */
function spin({ min, max }: Box, [x, y, z]: Readonly<Vec3>, yaw: number): Vec3 {
  const [centerX, centerZ] = [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2];
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  const [dx, dz] = [x - centerX, z - centerZ];
  return [centerX + dx * cos + dz * sin, y, centerZ + dz * cos - dx * sin];
}

/** 盒子离这一点水平不超过 reach 米。 */
export function isNear(box: Box, point: Readonly<Vec3>, reach: number): boolean {
  const [x, , z] = intoBox(box, point);
  const outside = (value: number, axis: 0 | 2): number =>
    Math.max(box.min[axis] - value, value - box.max[axis], 0);
  return Math.hypot(outside(x, 0), outside(z, 2)) <= reach;
}

/** 屋檐的盒子从台面画起，蹚在水里、站在水下路上的脚比它低，头顶照样有顶，米。 */
const WADING = 1;

export function isSheltered(shelters: readonly ShelterBox[], point: Readonly<Vec3>): boolean {
  return shelters.some((box) => {
    const local = intoBox(box, point);
    return local.every((value, axis) => {
      const low = axis === 1 ? box.min[axis] - WADING : box.min[axis];
      return value >= low && value <= box.max[axis];
    });
  });
}
