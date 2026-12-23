import { intoShelter, outOfShelter, type ShelterBox } from '../creature/surroundings.ts';
import { clamp, wrapAngle } from '../math/scalar.ts';
import { horizontalDistance, type Vec3, vec3, yawDirection } from '../math/vector.ts';

/** 露天的候选点：四周这么多个方向，由近到远每隔一步找一个。 */
const OPENING_DIRECTIONS = 16;
const OPENING_STEP = 0.5;
const OPENING_REACH = 20;
/** 转身一弧度顶走多少米路。 */
const OPENING_TURN_COST = 1.5;

export function nearestOpening(
  shelters: readonly ShelterBox[],
  { position, yaw }: { readonly position: Readonly<Vec3>; readonly yaw: number },
  travel: number,
  clearance: number,
): Vec3 | undefined {
  const covered = (point: Vec3): boolean =>
    shelters.some((box) => {
      const local = intoShelter(box, point);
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
      if (covered(point)) continue;
      const cost = distance + Math.abs(turn) * OPENING_TURN_COST;
      if (cost < bestCost) [best, bestCost] = [point, cost];
      break;
    }
  }
  return best;
}

export function nearestShelter(
  shelters: readonly ShelterBox[],
  position: Readonly<Vec3>,
  radius: number,
  scatter: () => number,
): Vec3 | undefined {
  const inside = shelters.map((box) => {
    const { min, max } = box;
    const local = intoShelter(box, position);
    const fit = (axis: 0 | 2): number => {
      const half = Math.max(0, (max[axis] - min[axis]) / 2 - radius);
      const center = (min[axis] + max[axis]) / 2;
      return clamp(local[axis], center - half, center + half) + scatter() * half * 0.3;
    };
    return outOfShelter(box, [fit(0), min[1], fit(2)]);
  });
  const distances = inside.map((point) => horizontalDistance(point, position));
  return inside[distances.indexOf(Math.min(...distances))];
}
