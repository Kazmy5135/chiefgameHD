import { clamp } from '../math/scalar.ts';
import { type Vec3, vec3 } from '../math/vector.ts';
import type { Pose } from '../rig/pose.ts';
import type { Ground } from './ground.ts';
import { type Box, intoBox, outOfBox } from './surroundings.ts';

/** 比脚底高不过这么多的矮东西跨过去，离脚底比这还高的在头顶上，米。 */
const STEP_OVER = 0.6;
const HEADROOM = 2;
/** 长宽都不到这么多的是柱子，米。 */
const POST = 1;
/** 找落脚点时一小步多长，米；比最薄的墙窄。 */
const STRIDE = 0.1;
/** 夹在两样东西中间时多推几遍。 */
const ROUNDS = 3;

function widest({ min, max }: Box): number {
  return Math.max(max[0] - min[0], max[2] - min[2]);
}

function isPost(box: Box): boolean {
  return widest(box) < POST;
}

/** 粗看碰不碰得到：盒子当成包住它的圆，远的不用细算。 */
function within([x, , z]: Readonly<Vec3>, reach: number, { min, max }: Box): boolean {
  const [width, depth] = [max[0] - min[0], max[2] - min[2]];
  const [dx, dz] = [x - (min[0] + max[0]) / 2, z - (min[2] + max[2]) / 2];
  return Math.hypot(dx, dz) < Math.hypot(width, depth) / 2 + reach;
}

/** 细柱子当圆的推：正对着平面走过来也会往旁边滑，不会顶在那儿原地跑。 */
function besidePost(local: Vec3, reach: number, { min, max }: Box): Vec3 | undefined {
  const center = vec3.lerp(min as Vec3, max as Vec3, 0.5);
  const away = [local[0] - center[0], 0, local[2] - center[2]];
  const gap = vec3.length(away);
  if (gap >= reach) return undefined;
  const outward = gap > 1e-6 ? vec3.scale(away, 1 / gap) : [1, 0, 0];
  return vec3.addScaled([center[0], local[1], center[2]], outward, reach);
}

/** 站在 point 的身子陷进盒子多少，往哪推能出来；没碰到就没有。 */
function overlap(point: Readonly<Vec3>, girth: number, box: Box): Vec3 | undefined {
  if (box.max[1] < point[1] + STEP_OVER || box.min[1] > point[1] + HEADROOM) return undefined;
  if (!within(point, girth, box)) return undefined;
  const local = intoBox(box, point);
  if (isPost(box)) return besidePost(local, girth + widest(box) / 2, box);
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

/** 身子撞上柱子和墙就贴着滑过去，离它至少 girth 米，改写 position。 */
export function keepOut(position: Vec3, girth: number, solids: readonly Box[]): void {
  for (let round = 0; round < ROUNDS; round++) {
    let touched = false;
    for (const box of solids) {
      const place = overlap(position, girth, box);
      if (!place) continue;
      const [x, , z] = outOfBox(box, place);
      [position[0], position[2]] = [x, z];
      touched = true;
    }
    if (!touched) return;
  }
}

/** 伸到身子外面的一处。 */
interface Feeler {
  readonly bone: string;
  readonly radius: number;
}

/** 站着时让开有多快，米/秒；走得比这快，就能让得一样快，冲过去也不会来不及。 */
const SIDESTEP_SPEED = 2.5;
/** 身子离柱子还有这么点就算贴着，米。 */
const PASSING = 0.1;

interface SidestepOptions {
  readonly pose: Pose;
  readonly solids: readonly Box[];
  /** 走得多快，米/秒。 */
  readonly speed: number;
  /** 身子中心离墙至少多远，米。 */
  readonly girth: number;
}

/** 伸出去的部位插进柱子和墙板时，身子往离开它的那边让，改写 position。 */
export function sidestep(
  position: Vec3,
  feelers: readonly Feeler[],
  { pose, solids, speed, girth }: SidestepOptions,
  dt: number,
): void {
  // 身子已经贴着柱子在绕了，两只手再各推一边就永远过不去。
  const others = solids.filter((box) => !isPost(box) || !overlap(position, girth + PASSING, box));
  const least: Vec3 = [0, 0, 0];
  const most: Vec3 = [0, 0, 0];
  for (const { bone, radius } of feelers) {
    const point = pose.worldPosition[pose.skeleton.indexOf(bone)];
    for (const box of others) {
      const push = retreat(point, radius, position, box);
      if (!push) continue;
      vec3.min(least, push, least);
      vec3.max(most, push, most);
    }
  }
  const push = vec3.add(least, most);
  const share = Math.min(1, (Math.max(SIDESTEP_SPEED, speed) * dt) / Math.max(vec3.length(push), 1e-6));
  vec3.addScaled(position, push, share, position);
}

/** 这一处怎么从盒子里出来：柱子从旁边绕开，正面顶着也走得过去；墙板往身子这一侧退。 */
function retreat(point: Readonly<Vec3>, radius: number, body: Readonly<Vec3>, box: Box): Vec3 | undefined {
  if (point[1] < box.min[1] || point[1] > box.max[1] || !within(point, radius, box)) return undefined;
  const local = intoBox(box, point);
  const home = intoBox(box, body);
  const center = vec3.lerp(box.min as Vec3, box.max as Vec3, 0.5);
  const half = vec3.scale(vec3.sub(box.max as Vec3, box.min as Vec3), 0.5);
  const [x, z] = [local[0] - center[0], local[2] - center[2]];
  if (Math.abs(x) >= half[0] + radius || Math.abs(z) >= half[2] + radius) return undefined;
  const [homeX, homeZ] = [home[0] - center[0], home[2] - center[2]];
  const push = (dx: number, dz: number): Vec3 =>
    vec3.sub(outOfBox(box, vec3.add(local, [dx, 0, dz])), point as Vec3);
  if (isPost(box)) {
    const away = Math.hypot(homeX, homeZ) || 1;
    const [sideX, sideZ] = [homeZ / away, -homeX / away];
    const offset = x * sideX + z * sideZ;
    const reach = Math.max(half[0], half[2]) + radius;
    const slide = (offset < 0 ? -reach : reach) - offset;
    return push(sideX * slide, sideZ * slide);
  }
  const outX = (homeX < 0 ? -1 : 1) * (half[0] + radius) - x;
  const outZ = (homeZ < 0 ? -1 : 1) * (half[2] + radius) - z;
  return Math.abs(outX) < Math.abs(outZ) ? push(outX, 0) : push(0, outZ);
}

/** 连腿带身子站不站得下。 */
export function hasRoom(point: Readonly<Vec3>, radius: number, solids: readonly Box[]): boolean {
  return solids.every((box) => overlap(point, radius, box) === undefined);
}

/** 从 from 贴着地面往 to 去，碰上柱子和墙就贴着边滑，最后能到哪；不会翻到墙那边。 */
export function reachable(
  from: Readonly<Vec3>,
  to: Readonly<Vec3>,
  girth: number,
  solids: readonly Box[],
): Vec3 {
  const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[2] - from[2]) / STRIDE));
  const stride = [(to[0] - from[0]) / steps, 0, (to[2] - from[2]) / steps];
  const point = [from[0], to[1], from[2]];
  keepOut(point, girth, solids);
  for (let step = 0; step < steps; step++) {
    vec3.add(point, stride, point);
    keepOut(point, girth, solids);
  }
  return point;
}

/** 走一步的前后；goal 是要找的人站多高，没有人就不写。 */
interface Stride {
  readonly from: Readonly<Vec3>;
  readonly position: Vec3;
  readonly goal?: number;
}

/** 离台沿要比离墙再远几成：脚迈出去的那一截也得有地方踩。 */
const FOOTROOM = 1.5;
/** 身子四周看几处地面。 */
const AROUND = Array.from({ length: 8 }, (_, i) => (i / 8) * 2 * Math.PI);

/**
 * 地面比脚下高或低过 ledge 的地方不去，四周也不伸出台沿，贴着边走，改写 position；
 * 人在那一层的照样去。返回拦没拦。
 */
export function keepLevel(
  { from, position, goal }: Stride,
  { girth, ledge }: { readonly girth: number; readonly ledge: number },
  ground: Ground,
): boolean {
  const level = (x: number, z: number): number => ground.project([x, position[1], z]).position[1];
  const here = level(from[0], from[2]);
  const isOff = (x: number, z: number): boolean => {
    const there = level(x, z);
    if (Math.abs(there - here) <= ledge) return false;
    return goal === undefined || Math.abs(goal - there) >= Math.abs(goal - here);
  };
  const reach = girth * FOOTROOM;
  const overhang = (x: number, z: number): number =>
    AROUND.filter((angle) => isOff(x + Math.cos(angle) * reach, z + Math.sin(angle) * reach)).length;
  // 落下来就在边上的，只要不更往外就让它挪
  const allowed = overhang(from[0], from[2]);
  const isFine = ([x, z]: readonly [number, number]): boolean => !isOff(x, z) && overhang(x, z) <= allowed;
  const [x, , z] = position;
  if (isFine([x, z])) return false;
  const still = [from[0], from[2]] as const;
  [position[0], position[2]] =
    (
      [
        [x, from[2]],
        [from[0], z],
      ] as const
    ).find(isFine) ?? still;
  return true;
}
