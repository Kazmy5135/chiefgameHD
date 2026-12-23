import { hasRoom } from '../creature/obstacles.ts';
import { type Box, intoBox, outOfBox, type ShelterBox, type Surroundings } from '../creature/surroundings.ts';
import { clamp, wrapAngle } from '../math/scalar.ts';
import { horizontalDistance, type Vec3, vec3, yawDirection } from '../math/vector.ts';

/** 露天的候选点：四周这么多个方向，由近到远每隔一步找一个。 */
const OPENING_DIRECTIONS = 16;
const OPENING_STEP = 0.5;
const OPENING_REACH = 20;
/** 转身一弧度顶走多少米路。 */
const OPENING_TURN_COST = 1.5;
/** 路上每擦着墙走一步，顶走多少米路；已经贴着墙的先往外走。 */
const OPENING_SCRAPE = 10;
/** 看路时一步多长，米。 */
const OPENING_PROBE = 0.25;

/** 最近的露天处。离屋檐至少 clearance 米，半径 radius 的身子四周离柱子和墙板也留出这么多。 */
export function nearestOpening(
  { shelters, solids = [] }: Pick<Surroundings, 'shelters' | 'solids'>,
  { position, yaw }: { readonly position: Readonly<Vec3>; readonly yaw: number },
  travel: number,
  clearance: number,
  radius = 0,
): Vec3 | undefined {
  const covered = (point: Vec3): boolean =>
    shelters.some((box) => {
      const local = intoBox(box, point);
      return ([0, 2] as const).every(
        (axis) => local[axis] > box.min[axis] - clearance && local[axis] < box.max[axis] + clearance,
      );
    });
  let best: Vec3 | undefined;
  let bestCost = Infinity;
  for (let i = 0; i < OPENING_DIRECTIONS; i++) {
    const turn = wrapAngle((i / OPENING_DIRECTIONS) * 2 * Math.PI);
    const direction = yawDirection(yaw + turn);
    for (let distance = travel; distance <= OPENING_REACH; distance += OPENING_STEP) {
      const point = vec3.addScaled(position as Vec3, direction, distance);
      if (covered(point) || !hasRoom(point, radius + clearance, solids)) continue;
      const scraped = scrapes(position, point, clearance, solids) * OPENING_SCRAPE;
      const cost = distance + Math.abs(turn) * OPENING_TURN_COST + scraped;
      if (cost < bestCost) [best, bestCost] = [point, cost];
      break;
    }
  }
  return best;
}

/** 直着走过去，有几步离墙和柱子不到 clearance 米。 */
function scrapes(
  from: Readonly<Vec3>,
  to: Readonly<Vec3>,
  clearance: number,
  solids: readonly Box[],
): number {
  const steps = Math.ceil(horizontalDistance(from, to) / OPENING_PROBE);
  return Array.from({ length: steps }, (_, i) => vec3.lerp(from as Vec3, to as Vec3, (i + 1) / steps)).filter(
    (point) => !hasRoom(point, clearance, solids),
  ).length;
}

/** 屋檐底下先试想去的那处，再试正中和四角中间，占了柱子、墙板的不要。 */
const SPOTS = [
  [0, 0],
  [0.5, 0.5],
  [-0.5, 0.5],
  [0.5, -0.5],
  [-0.5, -0.5],
] as const;

/** 这处屋檐底下身子站得下的地方，先挑想去的那处；一处都没有就是进不去。 */
function roomUnder(
  box: ShelterBox,
  radius: number,
  solids: readonly Box[],
  wanted?: Readonly<Vec3>,
): Vec3 | undefined {
  const { min, max } = box;
  const spots = SPOTS.map(([x, z]): Vec3 => {
    const place = (axis: 0 | 2, share: number): number =>
      (min[axis] + max[axis]) / 2 + (share * (max[axis] - min[axis])) / 2;
    return [place(0, x), min[1], place(2, z)];
  });
  return [...(wanted ? [wanted] : []), ...spots]
    .map((spot) => outOfBox(box, spot))
    .find((spot) => hasRoom(spot, radius, solids));
}

/** 附近有没有身子进得去的屋檐。 */
export function hasShelter(
  { shelters, solids = [] }: Pick<Surroundings, 'shelters' | 'solids'>,
  position: Readonly<Vec3>,
  radius: number,
  reach: number,
): boolean {
  return shelters.some((box) => {
    const center = vec3.lerp(box.min as Vec3, box.max as Vec3, 0.5);
    return horizontalDistance(center, position) <= reach && roomUnder(box, radius, solids) !== undefined;
  });
}

export function nearestShelter(
  { shelters, solids = [] }: Pick<Surroundings, 'shelters' | 'solids'>,
  position: Readonly<Vec3>,
  radius: number,
  scatter: () => number,
): Vec3 | undefined {
  const inside = shelters.flatMap((box) => {
    const { min, max } = box;
    const local = intoBox(box, position);
    const fit = (axis: 0 | 2): number => {
      const half = Math.max(0, (max[axis] - min[axis]) / 2 - radius);
      const center = (min[axis] + max[axis]) / 2;
      return clamp(local[axis], center - half, center + half) + scatter() * half * 0.3;
    };
    const place = roomUnder(box, radius, solids, [fit(0), min[1], fit(2)]);
    return place ? [place] : [];
  });
  const distances = inside.map((point) => horizontalDistance(point, position));
  return inside[distances.indexOf(Math.min(...distances))];
}
