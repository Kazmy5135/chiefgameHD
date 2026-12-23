import type { Vec3 } from '../math/vector.ts';
import type { Ground } from './ground.ts';

/** 离台沿要比离墙再远几成：脚迈出去的那一截也得有地方踩。 */
const FOOTROOM = 1.5;
/** 身子四周看几处地面。 */
const AROUND = Array.from({ length: 8 }, (_, i) => (i / 8) * 2 * Math.PI);
/** 前面是台沿时往旁边偏多少试着滑过去，弧度，先试偏得少的。 */
const SLIDES = [0.4, -0.4, 0.8, -0.8, 1.2, -1.2] as const;
/** 跳台沿：平地上也跳起这么高，每高低差 1 米再加这么多，米；往下拽的加速度，米/秒²。 */
const HOP = 0.12;
const HOP_SHARE = 0.35;
const PULL = 14;

/** 走一步的前后；goal 是要找的人站多高，没有人就不写。 */
interface Stride {
  readonly from: Readonly<Vec3>;
  readonly position: Vec3;
  readonly goal?: number;
}

interface Reach {
  /** 身子中心离墙多远，米。 */
  readonly girth: number;
  /** 高低差过了这么多就是台沿，米。 */
  readonly ledge: number;
}

/** 从台沿这边跳到那边。 */
export interface Hop {
  readonly landing: Vec3;
  readonly time: number;
  readonly height: number;
}

/** 站在这儿，身子四周有几个方向伸出了台沿；写了 goal 的，通往那个高度的台沿跳得过去，不算。 */
export function overhang(
  place: Readonly<Vec3>,
  { girth, ledge }: Reach,
  ground: Ground,
  goal?: number,
): number {
  const [x, y, z] = place;
  const here = levelAt(ground, y, x, z);
  const reach = girth * FOOTROOM;
  return AROUND.filter((angle) => {
    const level = levelAt(ground, y, x + Math.cos(angle) * reach, z + Math.sin(angle) * reach);
    if (Math.abs(level - here) <= ledge) return false;
    return goal === undefined || Math.abs(goal - level) >= Math.abs(goal - here);
  }).length;
}

/** 地面比脚下高或低过 ledge 的地方不走过去，四周也不伸出台沿，贴着边走，改写 position。返回拦没拦。 */
export function keepLevel({ from, position }: Stride, reach: Reach, ground: Ground): boolean {
  const [, y] = position;
  const here = levelAt(ground, y, from[0], from[2]);
  // 落下来就在边上的，只要不更往外就让它挪
  const allowed = overhang([from[0], y, from[2]], reach, ground);
  const isFine = (place: Readonly<Vec3>): boolean =>
    Math.abs(levelAt(ground, y, place[0], place[2]) - here) <= reach.ledge &&
    overhang(place, reach, ground) <= allowed;
  if (isFine(position)) return false;
  const [x, z] = [position[0] - from[0], position[2] - from[2]];
  const aside = SLIDES.map((angle): Vec3 => {
    const [along, across] = [Math.cos(angle) ** 2, Math.cos(angle) * Math.sin(angle)];
    return [from[0] + x * along - z * across, y, from[2] + z * along + x * across];
  }).find(isFine);
  [position[0], position[2]] = aside ? [aside[0], aside[2]] : [from[0], from[2]];
  return true;
}

/** 前面就是台沿、人又在那一层的，跳到那边去；不用跳就没有。 */
export function hopAhead(
  { from, position, goal }: Stride,
  { girth, ledge }: Reach,
  ground: Ground,
): Hop | undefined {
  const [x, z] = [position[0] - from[0], position[2] - from[2]];
  const distance = Math.hypot(x, z);
  if (goal === undefined || distance < 1e-5) return undefined;
  const level = (ahead: number): number =>
    levelAt(ground, from[1], from[0] + (x / distance) * ahead, from[2] + (z / distance) * ahead);
  const here = level(0);
  const edge = girth * FOOTROOM;
  const drop = level(edge) - here;
  if (Math.abs(drop) <= ledge || Math.abs(goal - here - drop) >= Math.abs(goal - here)) return undefined;
  const beyond = edge + girth;
  const far = Math.abs(level(beyond) - level(edge)) <= ledge ? beyond : edge;
  const height = HOP + Math.abs(drop) * HOP_SHARE;
  const landing = [from[0] + (x / distance) * far, level(far), from[2] + (z / distance) * far];
  return { landing, time: Math.sqrt((8 * height) / PULL), height };
}

function levelAt(ground: Ground, y: number, x: number, z: number): number {
  return ground.project([x, y, z]).position[1];
}
