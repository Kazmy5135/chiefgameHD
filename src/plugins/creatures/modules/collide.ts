import { type Box, intoBox } from '../creature/surroundings.ts';
import { rotate, type Vec3, vec3, yawRotation } from '../math/vector.ts';

/** 撞上一次：表面朝外的方向，陷进去多深。 */
export interface Bump {
  readonly normal: Readonly<Vec3>;
  readonly depth: number;
}

/** 湿肉撞石头：弹回几成，贴着滑时每步留几成速度。 */
const RESTITUTION = 0.35;
const SLIP = 0.97;
/** 陷进去的一步最多退出来多少，米；一次退完会看到瞬移。 */
const EXIT_STEP = 0.03;

/** 半径 radius 的球陷进盒子时，从最近的一面推出来。 */
export function pushOut(point: Vec3, radius: number, box: Box): Bump | undefined {
  const { min, max, yaw = 0 } = box;
  const local = intoBox(box, point);
  let depth = Infinity;
  let normal: Vec3 = [0, 1, 0];
  for (let axis = 0; axis < 3; axis++) {
    for (const [side, face] of [[-1, min[axis]] as const, [1, max[axis]] as const]) {
      const inside = side * (face - local[axis]) + radius;
      if (inside <= 0) return undefined;
      if (inside >= depth) continue;
      depth = inside;
      normal = [0, 0, 0];
      normal[axis] = side;
    }
  }
  const outward = rotate(normal, yawRotation(yaw));
  vec3.addScaled(point, outward, depth, point);
  return { normal: outward, depth };
}

/** 整条的位移碰到表面：往里的那部分弹回来，沿着表面的接着滑。 */
export function bounce(travel: Vec3, { normal, depth }: Bump): void {
  const into = vec3.dot(travel, normal as Vec3);
  const back = into < 0 ? -into * (1 + RESTITUTION) : 0;
  vec3.scale(travel, SLIP, travel);
  vec3.addScaled(travel, normal as Vec3, back + Math.min(depth, EXIT_STEP), travel);
}

/**
 * 关节够不过来、一串节点里还有陷着的，整条平着退出来一点。
 * 上一步的位置跟着一起挪，不攒速度，免得弹飞。
 */
export function withdraw(
  points: readonly Vec3[],
  previous: readonly Vec3[],
  radii: readonly number[],
  solids: readonly Box[] = [],
): void {
  for (const box of solids) {
    let worst: Bump | undefined;
    points.forEach((point, i) => {
      const bump = pushOut([...point], radii[i], box);
      if (bump && bump.depth > (worst?.depth ?? 0)) worst = bump;
    });
    if (!worst) continue;
    const { normal, depth } = worst;
    for (const point of [...points, ...previous]) {
      vec3.addScaled(point, normal as Vec3, Math.min(depth, EXIT_STEP), point);
    }
  }
}
