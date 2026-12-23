import { UP, type Vec3 } from '../math/vector.ts';

export interface GroundPoint {
  readonly position: Vec3;
  readonly normal: Readonly<Vec3>;
}

/** 站立面。第一段用平地和测试用的台阶，接场景后换成按碰撞盒查询的实现。 */
export interface Ground {
  /** 竖直投到站立面上。 */
  project(position: Readonly<Vec3>): GroundPoint;
}

export const FLAT_GROUND: Ground = {
  project: ([x, , z]) => ({ position: [x, 0, z], normal: UP }),
};
