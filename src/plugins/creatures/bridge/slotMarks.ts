import type { Slot } from '#engine';
import type { z } from 'zod';
import type { SlotPose } from '../creature/slots.ts';
import { quat, rotate, UP, type Vec3, vec3 } from '../math/vector.ts';

export type SlotMark = z.output<typeof Slot.schema>;

/** 一处能待的位置，给模拟用。 */
export interface Seat {
  readonly kind: string;
  readonly pose: SlotPose;
}

/** 标记里的一处：在哪，离开表面往哪，实体的朝向。 */
interface Spot {
  readonly kind: string;
  readonly position: Vec3;
  readonly outward: Vec3;
  readonly turn: readonly number[];
}

/** 离竖直多近算贴着表面往外指，用来定位置的朝向。 */
const LEVEL = 0.9;
/** 管口没写多深时，墙后头够一条过路管整个钻进去，米。 */
const PIPE_DEPTH = 3.4;

/** 贴着表面趴的：贴在墙上时头朝天，趴在平面上时朝实体的前方。 */
function clingTo({ kind, position, outward, turn }: Spot): Seat[] {
  const forward = Math.abs(outward[1]) > LEVEL ? rotate([0, 0, 1], turn as Vec3) : [...UP];
  return [{ kind, pose: { position, up: outward, forward } }];
}

/** 吊在梁底下的：头总朝天，沿实体的 X 来回挪。 */
function hangFrom({ kind, position, turn }: Spot, travel = 0): Seat[] {
  const rail = travel > 0 ? rotate([travel, 0, 0], turn as Vec3) : undefined;
  return [{ kind, pose: { position, up: UP, forward: rotate([0, 0, 1], turn as Vec3), rail } }];
}

/** 管口给两处：从外面钻进去的口上，和里头等着、能顺着管子挪出来的地方。背后没地方藏的不给。 */
function boreInto({ kind, position, outward }: Spot, travel = PIPE_DEPTH): Seat[] {
  if (travel === 0) return [];
  const out = vec3.scale(outward, travel);
  const inside = vec3.sub(position, out);
  return [
    { kind, pose: { position, up: UP, forward: vec3.negate(outward), rail: vec3.negate(out) } },
    { kind: 'pipe_exit', pose: { position: inside, up: UP, forward: outward, rail: out } },
  ];
}

const SEATING: Partial<Record<SlotMark['kind'], (spot: Spot, travel?: number) => Seat[]>> = {
  lamp_hook: hangFrom,
  pipe_mouth: boreInto,
};

/** 场景里的一个 Slot 标记换成怪物能占的位置。travel 是待在上面能挪多远，米。 */
export function seatsOf(mark: SlotMark, matrix: Float32Array, travel?: number): Seat[] {
  const { kind, count, radius, skip, facing } = mark;
  const turn = quat.fromMat(matrix);
  const origin = [matrix[12], matrix[13], matrix[14]];
  return Array.from({ length: count }, (_, i) => i)
    .filter((i) => !skip.includes(i))
    .flatMap((i) => {
      const angle = (i / count) * 2 * Math.PI;
      // 第一处在 +X，往 +Z 数。
      const around = [Math.cos(angle), 0, Math.sin(angle)];
      const directions = { up: UP, down: [0, -1, 0], out: around, in: vec3.negate(around) };
      const position = vec3.add(origin, rotate(vec3.scale(around, radius), turn));
      const outward = vec3.normalize(rotate(directions[facing], turn));
      return (SEATING[kind] ?? clingTo)({ kind, position, outward, turn }, travel);
    });
}
