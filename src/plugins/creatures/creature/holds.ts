import type { Vec3 } from '../math/vector.ts';

/**
 * 场景里能抓的一处：拱石、铜圈、横梁。触腕自己挑，自己换。
 * 给了 radius 就是一根杆子，腕会绕上去；不给就是一面墙，腕贴着趴。
 */
export interface Hold {
  readonly kind: string;
  /** 贴上去的点，在表面上。 */
  readonly position: Readonly<Vec3>;
  /** 表面朝外的方向。 */
  readonly normal: Readonly<Vec3>;
  /** 贴上之后腕往哪边走，在表面里。 */
  readonly along: Readonly<Vec3>;
  readonly radius?: number;
}
