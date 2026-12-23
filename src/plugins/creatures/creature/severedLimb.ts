import { DEGREES, saturate } from '../math/scalar.ts';
import { quat, rotate, UP, type Vec3, vec3 } from '../math/vector.ts';
import { perpendicular } from '../modules/curve.ts';
import type { Strand } from '../modules/strand.ts';
import type { Pose } from '../rig/pose.ts';
import type { Ground } from './ground.ts';

/** 掉下来以后自己卷三下，越卷越没劲，最后松松地蜷着。 */
const CURLS = 3;
const CURL_TIME = 2.6;
/** 卷紧时每节弯多少度，最后蜷着时剩多少。 */
const TIGHT = 34;
const REST = 9;
const WAVE = { limp: 0.35, spent: 0.93 };

/** 卷到关节上限的几成。 */
const CURL_SHARE = 0.9;

/** 砍下来的那截：没有身体带着，只剩重力、惯性和还没死透的抽动。 */
export class SeveredLimb {
  readonly strand: Strand;
  private elapsed = 0;

  constructor(strand: Strand) {
    this.strand = strand;
  }

  update(pose: Pose, ground: Ground, dt: number): void {
    this.elapsed += dt;
    const spent = saturate(this.elapsed / CURL_TIME);
    const pulse = Math.sin(spent * CURLS * Math.PI) ** 2 * (1 - spent * 0.55);
    const step = {
      limp: WAVE.limp + (WAVE.spent - WAVE.limp) * spent,
      gravity: 9.8,
      stretch: 1,
      ground,
    };
    this.strand.update(this.curled((REST * spent + TIGHT * pulse) * DEGREES), undefined, step, dt);
    this.strand.write(pose, step, true);
  }

  /** 以自己的正中为准往一边卷，两头一起收。 */
  private curled(bend: number): Vec3[] {
    const { points, lengths, bends } = this.strand;
    const middle = Math.floor(lengths.length / 2);
    const along = vec3.normalize(vec3.sub(points[middle + 1], points[middle]));
    const axis = vec3.cross(along, perpendicular(UP, along));
    const shape = points.map((point) => [...point]);
    // 从正中往两头一节节累加，每节都不超过关节的上限。
    const turns = lengths.map(() => 0);
    const limited = (i: number): number => Math.min(bend, bends[i] * CURL_SHARE);
    for (let i = middle + 1; i < turns.length; i++) turns[i] = turns[i - 1] + limited(i);
    for (let i = middle - 1; i >= 0; i--) turns[i] = turns[i + 1] - limited(i + 1);
    const direction = (i: number): Vec3 => rotate(along, quat.fromAxisAngle(axis, turns[i]));
    for (let i = middle; i < lengths.length; i++)
      vec3.addScaled(shape[i], direction(i), lengths[i], shape[i + 1]);
    for (let i = middle - 1; i >= 0; i--) vec3.addScaled(shape[i + 1], direction(i), -lengths[i], shape[i]);
    return shape;
  }
}
