import type { Wall } from '../creature/holds.ts';
import { saturate } from '../math/scalar.ts';
import { type Vec3, vec3 } from '../math/vector.ts';

/** 触腕的一节，从 from 往外伸。 */
export interface Reach {
  readonly from: Readonly<Vec3>;
  /** 梢那头的粗细（半径），米。 */
  readonly radius: number;
  /** 后面几节弯到底能走出多小的弧，米；0 是碰到墙才拐。 */
  readonly turning: number;
}

/** 离墙多近才理会，米。 */
const NEAR = 0.01;

/**
 * 把一节的梢头 point 推到墙外。冲着墙去的要提前拐：关节一次只能弯这么多，
 * 等碰到了再拐，后面几节就进墙了。返回墙推了它多少。
 */
export function veer(point: Vec3, { from, radius, turning }: Reach, walls: readonly Wall[]): Vec3 {
  const start = [...point];
  const along = vec3.normalize(vec3.sub(point, from as Vec3));
  for (const wall of walls) {
    const away = [...point];
    wall.clear(away, radius + turning);
    vec3.sub(away, point, away);
    if (vec3.length(away) < NEAR) continue;
    const toward = saturate(-vec3.dot(along, vec3.normalize(away)));
    wall.clear(point, radius + turning * (1 - Math.sqrt(1 - toward ** 2)));
  }
  return vec3.sub(point, start);
}
