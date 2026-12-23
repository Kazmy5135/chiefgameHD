import type { Vec3 } from '../math/vector.ts';
import type { Ground } from './ground.ts';
import type { Hold } from './holds.ts';

/** 怪物眼里的猎手。没有正式模型前由占位目标提供。 */
export interface Target {
  readonly id: string;
  /** 脚底。 */
  readonly position: Readonly<Vec3>;
  readonly velocity: Readonly<Vec3>;
  readonly radius: number;
  readonly height: number;
}

export interface Box {
  readonly min: Readonly<Vec3>;
  readonly max: Readonly<Vec3>;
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
}

/** 雨强超过它才算下雨。 */
export const RAIN_THRESHOLD = 0.15;

export function isSheltered(shelters: readonly ShelterBox[], [x, y, z]: Readonly<Vec3>): boolean {
  return shelters.some(
    ({ min, max }) => x >= min[0] && x <= max[0] && z >= min[2] && z <= max[2] && y >= min[1] && y <= max[1],
  );
}
