import { findGround, type Levels, Shelter, Slot, Solid, type World, WorldMatrix } from '#engine';
import { mat4 } from 'wgpu-matrix';
import type { Ground } from '../creature/ground.ts';
import type { Hold, Wall } from '../creature/holds.ts';
import { keepOut } from '../creature/obstacles.ts';
import type { SlotBoard, SlotPose } from '../creature/slots.ts';
import type { Box } from '../creature/surroundings.ts';
import { vaultHolds, vaultRimHolds, vaultSeat, vaultWall } from '../creature/vault.ts';
import { quat, rotate, unrotate, UP, type Vec3, vec3, yawOf } from '../math/vector.ts';
import { SlotRail, Vault } from './components.ts';
import { seatsOf } from './slotMarks.ts';

/** 怪物比人高大，一步能跨上这么高，米。 */
const STEP_HEIGHT = 1.2;

/** 脚离柱子和墙板至少多远，米。 */
const FOOT_ROOM = 0.15;

/** 场景里和怪物有关的东西：地面、屋檐、墙、能抓的点、能待的位置。都不动，载入时读一次；地面每次现查。 */
export class ScenePerception {
  readonly ground: Ground;
  readonly shelters: readonly Box[];
  readonly solids: readonly Box[];
  readonly holds: readonly Hold[];
  readonly walls: readonly Wall[];

  /** 脚下没有台面的地方，算站在最低的地面 lowestGround 上。 */
  constructor(world: World, { lowestGround }: Levels) {
    this.ground = {
      project: ([x, y, z]) => {
        const hit = findGround(world, [x, y, z], STEP_HEIGHT);
        if (!hit) return { position: [x, lowestGround, z], normal: UP };
        return { position: [x, hit.height, z], normal: [...hit.normal] };
      },
      clear: (position) => {
        const place: Vec3 = [...position];
        keepOut(place, FOOT_ROOM, this.solids);
        return place;
      },
    };
    this.shelters = boxesOf(world, Shelter);
    this.solids = boxesOf(world, Solid);
    this.holds = [...world.query(Vault, WorldMatrix)].flatMap(
      ([, { rows, depth, lip, ...shape }, { current }]) => {
        const { point, direction } = placedBy(current);
        return [...vaultHolds(shape, rows), ...vaultRimHolds(shape, depth[1] + lip)].map(
          ({ kind, position, normal, along }) => ({
            kind,
            position: point(position),
            normal: direction(normal),
            along: direction(along),
          }),
        );
      },
    );
    this.walls = [...world.query(Vault, WorldMatrix)].map(
      ([
        ,
        {
          depth: [back, front],
          lip,
          ...shape
        },
        { current },
      ]) => {
        const { point, local } = placedBy(current);
        const wall = vaultWall(shape, [back - lip, front + lip]);
        return {
          clear(position, margin) {
            const inside = local(position);
            wall.clear(inside, margin);
            vec3.copy(point(inside), position);
          },
        };
      },
    );
  }

  /** 把场景标出来的位置登记给怪物占。 */
  offerSlots(world: World, board: SlotBoard): void {
    for (const [entity, mark, { current }] of world.query(Slot, WorldMatrix)) {
      for (const { kind, pose } of seatsOf(mark, current, world.get(entity, SlotRail)?.travel)) {
        board.add({ kind, open: () => true, read: () => pose });
      }
    }
    for (const [, { seat }, { current }] of world.query(Vault, WorldMatrix)) {
      const { point, direction } = placedBy(current);
      const { position, up, forward, rail } = vaultSeat(seat.height, seat.slide);
      const pose: SlotPose = {
        position: point(position),
        up: direction(up),
        forward: direction(forward),
        rail: rail && direction(rail),
      };
      board.add({ kind: seat.kind, open: () => true, read: () => pose });
    }
  }
}

/** 实体自己的坐标和世界坐标来回换；local 从世界换回来。 */
function placedBy(
  matrix: Float32Array,
): Record<'point' | 'direction' | 'local', (value: Readonly<Vec3>) => Vec3> {
  const turn = quat.fromMat(matrix);
  const origin = [matrix[12], matrix[13], matrix[14]];
  const direction = (value: Readonly<Vec3>): Vec3 => rotate(value, turn);
  return {
    direction,
    point: (value) => vec3.add(origin, direction(value)),
    local: (value) => unrotate(vec3.sub(value as Vec3, origin), turn),
  };
}

/** 场景里的盒子换成世界坐标的范围；只认绕竖轴转的，斜着放的当成正的。 */
function boxesOf(world: World, kind: typeof Shelter | typeof Solid): Box[] {
  return [...world.query(kind, WorldMatrix)].map(([, { size }, { current }]) => {
    const center = [...mat4.getTranslation(current)];
    const half = vec3.scale(size, 0.5);
    const forward = [current[8], current[9], current[10]];
    return { min: vec3.sub(center, half), max: vec3.add(center, half), yaw: yawOf(forward) };
  });
}
