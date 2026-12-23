import { clamp } from '../math/scalar.ts';
import { type Vec3, vec3 } from '../math/vector.ts';
import { type Box, intoBox, outOfBox } from './surroundings.ts';

/** 身子占活动半径的几成：腿能跨、能收，只有身子会被挡住。 */
const GIRTH = 0.7;
/** 比脚底高不过这么多的矮东西跨过去，离脚底比这还高的在头顶上，米。 */
const STEP_OVER = 0.6;
const HEADROOM = 2;
/** 夹在两样东西中间时多推几遍。 */
const ROUNDS = 3;

/** 站在 point 的身子陷进盒子多少，往哪推能出来；没碰到就没有。 */
function overlap(point: Readonly<Vec3>, girth: number, box: Box): Vec3 | undefined {
  if (box.max[1] < point[1] + STEP_OVER || box.min[1] > point[1] + HEADROOM) return undefined;
  const local = intoBox(box, point);
  const edge: Vec3 = [
    clamp(local[0], box.min[0], box.max[0]),
    local[1],
    clamp(local[2], box.min[2], box.max[2]),
  ];
  const away = vec3.sub(local, edge);
  const gap = Math.hypot(away[0], away[2]);
  if (gap >= girth) return undefined;
  if (gap > 1e-6) return vec3.addScaled(local, away, (girth - gap) / gap);
  // 中心已经在盒子里：从最近的那一面出去。
  const exits: Vec3[] = [
    [box.min[0] - girth, local[1], local[2]],
    [box.max[0] + girth, local[1], local[2]],
    [local[0], local[1], box.min[2] - girth],
    [local[0], local[1], box.max[2] + girth],
  ];
  return exits.reduce((best, exit) =>
    vec3.distance(exit, local) < vec3.distance(best, local) ? exit : best,
  );
}

/** 身子撞上柱子和墙就贴着滑过去，改写 position。 */
export function keepOut(position: Vec3, radius: number, solids: readonly Box[]): void {
  for (let round = 0; round < ROUNDS; round++) {
    let touched = false;
    for (const box of solids) {
      const place = overlap(position, radius * GIRTH, box);
      if (!place) continue;
      const [x, , z] = outOfBox(box, place);
      [position[0], position[2]] = [x, z];
      touched = true;
    }
    if (!touched) return;
  }
}

/** 连腿带身子站不站得下。 */
export function hasRoom(point: Readonly<Vec3>, radius: number, solids: readonly Box[]): boolean {
  return solids.every((box) => overlap(point, radius, box) === undefined);
}
