import { horizontalDistance, type Vec3, vec3 } from '../math/vector.ts';
import { overhang } from './ledges.ts';
import { hasRoom } from './obstacles.ts';
import { type Box, isNear, type Surroundings } from './surroundings.ts';

/** 找路时一格多大、沿直线看路时一步多长，米。 */
const CELL = 0.35;
const PROBE = 0.15;
/** 往旁边看八格；斜着走长一些。 */
const AROUND = [-1, 0, 1].flatMap((x) => [-1, 0, 1].map((z) => [x, z] as const)).filter(([x, z]) => x || z);
/** 最多看这么多格；不另说的，绕路最多比直线多走这么多米，再远就算走不通。 */
const BUDGET = 1200;
const DETOUR = 9;
/** 离人这么近、中间没隔着东西就算走到了，米。 */
const BESIDE = 0.75;
/** 两边隔着的东西多细也算隔着，米。 */
const SLIM = 0.05;
/** 离障碍正好 girth 的地方也站得下，米。 */
const SLACK = 0.02;
/** 人脚下和这儿差不过这么多就够得着，米。 */
const REACH_UP = 0.8;

/** 谁在找路。 */
export interface Walker {
  /** 身子中心离墙多远，米。 */
  readonly girth: number;
  /** 高低差过了这么多就是台沿，米，人在另一层才往那边跳；不写自己爬得上去。 */
  readonly ledge: number | undefined;
}

type Terrain = Required<Pick<Surroundings, 'ground' | 'solids'>>;

interface Step {
  readonly place: Vec3;
  readonly walked: number;
  readonly total: number;
  readonly before: Step | undefined;
}

/**
 * 从 from 走到 to 跟前，绕开柱子和墙，不走下没必要下的台沿。返回一路要经过的拐点，最后一个就是 to；
 * 走不通、要比直线多走 detour 米以上就没有。
 */
export function findRoute(
  from: Readonly<Vec3>,
  to: Readonly<Vec3>,
  walker: Walker,
  { ground, solids = [] }: Pick<Surroundings, 'ground' | 'solids'>,
  detour = DETOUR,
): Vec3[] | undefined {
  const straight = horizontalDistance(from, to);
  const near = { ground, solids: solids.filter((box) => isNear(box, from, straight + detour)) };
  if (isClear(from, to, walker, near)) return [[...to]];
  const last = search(from, to, walker, near, straight + detour);
  if (!last) return undefined;
  const places: Vec3[] = [];
  for (let step: Step | undefined = last; step; step = step.before) places.unshift(step.place);
  return [...corners(places, walker, near), [...to]];
}

/** 直着就能走到他跟前。到了跟前就不看站不站得下，人自己可能贴着墙。 */
function isClear(from: Readonly<Vec3>, to: Readonly<Vec3>, walker: Walker, terrain: Terrain): boolean {
  if (!isOpen(from, to, terrain.solids)) return false;
  const end = walk(from, to, BESIDE, walker, terrain);
  return end !== undefined && Math.abs(end[1] - to[1]) < REACH_UP;
}

/** 从起点一格一格往外看，先看离人近的。 */
function search(
  from: Readonly<Vec3>,
  to: Readonly<Vec3>,
  walker: Walker,
  { ground, solids }: Terrain,
  limit: number,
): Step | undefined {
  const open: Step[] = [
    { place: [...from], walked: 0, total: horizontalDistance(from, to), before: undefined },
  ];
  const seen = new Set<string>([cellOf(from, from)]);
  for (let looked = 0; looked < BUDGET && open.length > 0; looked++) {
    const step = takeNearest(open);
    const { place, walked } = step;
    if (isBeside(place, to, solids)) return step;
    for (const [x, z] of AROUND) {
      const wanted = [place[0] + x * CELL, place[1], place[2] + z * CELL];
      const total = walked + Math.hypot(x, z) * CELL + horizontalDistance(wanted, to);
      const cell = cellOf(ground.project(wanted).position, from);
      if (seen.has(cell) || total > limit) continue;
      const next = stepTo(wanted, place, to, walker, ground);
      if (!next) continue;
      seen.add(cell);
      if (!hasRoom(next, walker.girth - SLACK, solids)) continue;
      open.push({ place: next, walked: walked + Math.hypot(x, z) * CELL, total, before: step });
    }
  }
  return undefined;
}

/**
 * 挪到旁边一处踩在哪。高低差成了台沿、又不是往人那一层去的，过不去；身子要比原来更伸出台沿的，
 * 走起来会被台沿拦住，也过不去。
 */
function stepTo(
  [x, , z]: Readonly<Vec3>,
  here: Readonly<Vec3>,
  goal: Readonly<Vec3>,
  { girth, ledge }: Walker,
  ground: Terrain['ground'],
): Vec3 | undefined {
  const next = ground.project([x, here[1], z]).position;
  if (ledge === undefined) return next;
  if (Math.abs(next[1] - here[1]) > ledge) {
    return Math.abs(goal[1] - next[1]) < Math.abs(goal[1] - here[1]) ? next : undefined;
  }
  const out = overhang(next, { girth, ledge }, ground, goal[1]);
  return out === 0 || out <= overhang(here, { girth, ledge }, ground, goal[1]) ? next : undefined;
}

function isBeside(place: Readonly<Vec3>, to: Readonly<Vec3>, solids: readonly Box[]): boolean {
  const level = Math.abs(place[1] - to[1]) < REACH_UP;
  return level && horizontalDistance(place, to) <= BESIDE && isOpen(place, to, solids);
}

/** 两处中间没隔着墙。只看脚边那几十厘米，贴着墙站的人不算隔着。 */
function isOpen(from: Readonly<Vec3>, to: Readonly<Vec3>, solids: readonly Box[]): boolean {
  const steps = Math.ceil(horizontalDistance(from, to) / PROBE);
  return Array.from({ length: Math.max(0, steps - 1) }, (_, i) =>
    vec3.lerp(from as Vec3, to as Vec3, (i + 1) / steps),
  ).every((point) => hasRoom(point, SLIM, solids));
}

/** 只留真要拐弯的地方：从一处能直着看到的最远一处，就是下一个拐点。 */
function corners(places: readonly Vec3[], walker: Walker, terrain: Terrain): Vec3[] {
  const turns: Vec3[] = [];
  let at = 0;
  while (at < places.length - 1) {
    let next = at + 1;
    while (next + 1 < places.length && walk(places[at], places[next + 1], 0, walker, terrain)) next++;
    turns.push(places[next]);
    at = next;
  }
  return turns;
}

/** 直着从 from 往 to 走，离 to 还有 short 米停下，返回停在哪；身子过不去、有台沿就没有。 */
function walk(
  from: Readonly<Vec3>,
  to: Readonly<Vec3>,
  short: number,
  walker: Walker,
  { ground, solids }: Terrain,
): Vec3 | undefined {
  const distance = horizontalDistance(from, to);
  let here = [...from] as Vec3;
  for (let walked = PROBE; walked < distance - short; walked += PROBE) {
    const next = stepTo(vec3.lerp(from as Vec3, to as Vec3, walked / distance), here, to, walker, ground);
    if (!next || !hasRoom(next, walker.girth - SLACK, solids)) return undefined;
    here = next;
  }
  return here;
}

function takeNearest(open: Step[]): Step {
  let best = 0;
  for (let i = 1; i < open.length; i++) if (open[i].total < open[best].total) best = i;
  const [step] = open.splice(best, 1);
  return step;
}

/** 同一处上下两层分开记。 */
function cellOf([x, y, z]: Readonly<Vec3>, [fromX, , fromZ]: Readonly<Vec3>): string {
  return `${Math.round((x - fromX) / CELL)},${Math.round((z - fromZ) / CELL)},${Math.round(y * 2)}`;
}
