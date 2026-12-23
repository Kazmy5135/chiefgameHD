import { DEGREES } from '../math/scalar.ts';
import { type Vec3, vec3 } from '../math/vector.ts';
import type { Loop } from './loop.ts';

/** 量走向时往前后看多少度。 */
const TANGENT = 4 * DEGREES;
/** 过头多少以内是往回退，再多就接着绕一圈。 */
const BACK_UP = 100 * DEGREES;

/** 一只长条的怪盘在别人身上的那一圈里：头在哪个角度，盘进去多长了。 */
export class Winding {
  /** 盘进去多长，米；后面还没盘进来的一截仍然顺着来时的路。 */
  wound = 0;
  private readonly read: () => Loop;
  private loop: Loop;
  private angle: number;

  /**
   * 从 from 顺着切线进来，身子不用在进口折一下。
   * 总是往宿主的左边绕，动作里「往外拐」才知道是哪边。
   */
  constructor(read: () => Loop, from: Readonly<Vec3>) {
    this.read = read;
    this.loop = read();
    const { angle, distance } = this.loop.locate(from);
    this.angle = angle + Math.acos(Math.min(1, this.loop.radius / distance));
  }

  /** 宿主这一步动过了，圈跟着重新摆。 */
  refresh(): void {
    this.loop = this.read();
  }

  /** 头沿着圈往前挪；负数是往后退。 */
  advance(distance: number): void {
    this.angle += distance / this.loop.radius;
    this.wound = Math.max(0, this.wound + distance);
  }

  /** 从头往后 distance 米处；负数是头的前面。 */
  sample(distance: number): Vec3 {
    const { loop } = this;
    return loop.at(this.angle - distance / loop.radius);
  }

  get tangent(): Vec3 {
    const { loop } = this;
    return vec3.normalize(vec3.sub(loop.at(this.angle + TANGENT), loop.at(this.angle - TANGENT)));
  }

  /** 头还差多少弧度到 position 那一侧再过去 past。差得多就一直往前绕；只过头一点才往回退。 */
  toward(position: Readonly<Vec3>, past: number): number {
    const full = 2 * Math.PI;
    const gap = this.loop.locate(position).angle + past - this.angle;
    const ahead = ((gap % full) + full) % full;
    return ahead > full - BACK_UP ? ahead - full : ahead;
  }
}
