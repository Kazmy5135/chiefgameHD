import { clamp } from '../math/scalar.ts';
import { rotate, type Vec3, vec3, yawRotation } from '../math/vector.ts';
import { type Box, intoBox } from './surroundings.ts';

/** 矮过这么多的迈得过去，比脚底高过这么多的从底下钻过去，米。 */
const STEP_OVER = 0.08;
const HEADROOM = 1;
/** 一步最多退出来多少，米；比谁都跑得快，又不会看到瞬移。 */
const EXIT_STEP = 0.1;
/** 这么窄的是柱子，正面撞上就从旁边绕，米；更宽的是墙，沿着滑。 */
const POST = 1.5;
/** 找落脚点时一小步多长，米；比最薄的墙窄。 */
const STRIDE = 0.1;
/** 绕柱子时，被挡住的那份速度有多少转成往旁边走。 */
const SIDESTEP = 0.8;

/** 走路的身子：脚底和这一步的速度。 */
interface Walker {
  readonly position: Vec3;
  readonly velocity: Vec3;
}

/** 走进柱子、墙里时，把身子退到离它 girth 米的地方，往里的速度改成沿着边滑。 */
export function skirt(
  { position, velocity }: Walker,
  girth: number,
  solids: readonly Box[],
  dt: number,
): void {
  for (const box of solids) {
    const out = outOf(box, position, girth);
    if (!out) continue;
    const { depth, normal } = out;
    vec3.addScaled(position, normal, Math.min(depth, EXIT_STEP), position);
    const into = -vec3.dot(velocity, normal);
    if (into <= 0) continue;
    vec3.addScaled(velocity, normal, into, velocity);
    const aside = sideOf(box, position, normal);
    if (!aside) continue;
    vec3.addScaled(position, aside, into * SIDESTEP * dt, position);
    vec3.addScaled(velocity, aside, into * SIDESTEP, velocity);
  }
}

/** 从 from 贴着地面往 to 去，碰上柱子和墙就贴着边停下，最后能到哪；不会翻到墙那边。 */
export function reachable(
  from: Readonly<Vec3>,
  to: Readonly<Vec3>,
  girth: number,
  solids: readonly Box[] = [],
): Vec3 {
  const steps = Math.ceil(Math.hypot(to[0] - from[0], to[2] - from[2]) / STRIDE);
  const stride = steps > 0 ? [(to[0] - from[0]) / steps, 0, (to[2] - from[2]) / steps] : [0, 0, 0];
  const point = [from[0], to[1], from[2]];
  for (let step = 0; step <= steps; step++) {
    if (step > 0) vec3.add(point, stride, point);
    for (const box of solids) {
      const out = outOf(box, point, girth);
      if (out) vec3.addScaled(point, out.normal, out.depth, point);
    }
  }
  return point;
}

/** 平着看离盒子不到 girth 米时，往哪边退、退多少。 */
function outOf(box: Box, point: Readonly<Vec3>, girth: number): { normal: Vec3; depth: number } | undefined {
  const { min, max, yaw = 0 } = box;
  if (max[1] < point[1] + STEP_OVER || min[1] > point[1] + HEADROOM) return undefined;
  const [x, , z] = intoBox(box, point);
  const offset = [x - clamp(x, min[0], max[0]), 0, z - clamp(z, min[2], max[2])];
  const distance = vec3.length(offset);
  if (distance >= girth) return undefined;
  const turn = yawRotation(yaw);
  if (distance > 0) {
    return { normal: rotate(vec3.scale(offset, 1 / distance), turn), depth: girth - distance };
  }
  const [depth, normal] = [
    [x - min[0], [-1, 0, 0]] as const,
    [max[0] - x, [1, 0, 0]] as const,
    [z - min[2], [0, 0, -1]] as const,
    [max[2] - z, [0, 0, 1]] as const,
  ].reduce((nearest, face) => (face[0] < nearest[0] ? face : nearest));
  return { normal: rotate(normal, turn), depth: depth + girth };
}

/** 挡路的是柱子时从哪边绕：身子已经偏向的那边。墙不绕。 */
function sideOf({ min, max }: Box, position: Readonly<Vec3>, normal: Readonly<Vec3>): Vec3 | undefined {
  if (Math.hypot(max[0] - min[0], max[2] - min[2]) > POST) return undefined;
  const aside = [normal[2], 0, -normal[0]];
  const center = vec3.lerp(min as Vec3, max as Vec3, 0.5);
  return vec3.dot(vec3.sub(position as Vec3, center), aside) < 0 ? vec3.negate(aside) : aside;
}
