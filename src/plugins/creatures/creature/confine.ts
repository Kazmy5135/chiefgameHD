import { type Vec3, vec3 } from '../math/vector.ts';
import { hopAhead, keepLevel } from './ledges.ts';
import type { Mover } from './mover.ts';
import { keepOut } from './obstacles.ts';
import type { Surroundings } from './surroundings.ts';

/** 这一步从哪走来的，和身子过不去的地方。 */
interface Limits {
  readonly from: Readonly<Vec3>;
  /** 身子中心离墙多远，米。 */
  readonly girth: number;
  /** 高低差过了这么多就跳或绕，米；不写自己爬。 */
  readonly ledge: number | undefined;
  /** 要找的人站多高。 */
  readonly goal: number | undefined;
}

/** 走完一步，让柱子、墙和台沿挡住身子；该上下台沿时改成跳。 */
export function confine(
  mover: Mover,
  { from, girth, ledge, goal }: Limits,
  { ground, solids = [] }: Pick<Surroundings, 'ground' | 'solids'>,
  dt: number,
): void {
  const { position, velocity } = mover;
  keepOut(position, girth, solids);
  if (ledge === undefined) return;
  const stride = { from, position, goal };
  const hop = hopAhead(stride, { girth, ledge }, ground);
  if (hop) {
    vec3.copy(from as Vec3, position);
    mover.startLeap(hop.landing, hop.time, hop.height);
  } else if (keepLevel(stride, { girth, ledge }, ground)) {
    // 腿按实际走的快慢迈，不在台沿上原地跑
    for (const axis of [0, 2]) velocity[axis] = (position[axis] - from[axis]) / dt;
  }
}
