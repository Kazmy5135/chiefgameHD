import { defineRuntimeComponent, findGround, Shelter, type World, WorldMatrix } from '#engine';
import { mat4 } from 'wgpu-matrix';
import type { Ground } from '../creature/ground.ts';
import type { Hold, Wall } from '../creature/holds.ts';
import type { SlotBoard, SlotPose } from '../creature/slots.ts';
import type { ShelterBox } from '../creature/surroundings.ts';
import { vaultHolds, vaultSeat, vaultWall } from '../creature/vault.ts';
import { quat, rotate, unrotate, UP, type Vec3, vec3, yawOf } from '../math/vector.ts';
import { Vault } from './components.ts';

/** 场景里怪物能待的位置，由场景搭建那边的 Slot 组件标出来；这里只读。 */
interface SlotMark {
  readonly kind: string;
  readonly count: number;
  readonly radius: number;
  readonly facing: 'up' | 'down' | 'out' | 'in';
}

const SceneSlot = defineRuntimeComponent<SlotMark>('Slot');

/** 怪物比人高大，一步能跨上这么高，米。 */
const STEP_HEIGHT = 1.2;
/** 栈道外面是水，踩空了落在水底，米。 */
const WATER_BED = -0.6;
/** 离表面多近算贴着表面往外指，用来定位置的朝向。 */
const LEVEL = 0.9;

/** 场景里和怪物有关的东西：地面、屋檐、能抓的点、能待的位置。都不动，载入时读一次；地面每次现查。 */
export class ScenePerception {
  readonly ground: Ground;
  readonly shelters: readonly ShelterBox[];
  readonly holds: readonly Hold[];
  readonly walls: readonly Wall[];

  constructor(world: World) {
    this.ground = {
      project: ([x, y, z]) => {
        const hit = findGround(world, [x, y, z], STEP_HEIGHT);
        if (!hit) return { position: [x, WATER_BED, z], normal: UP };
        return { position: [x, hit.height, z], normal: [...hit.normal] };
      },
    };
    this.shelters = [...world.query(Shelter, WorldMatrix)].map(([, { size }, { current }]) => {
      const center = [...mat4.getTranslation(current)];
      const half = vec3.scale(size, 0.5);
      const forward = [current[8], current[9], current[10]];
      return { min: vec3.sub(center, half), max: vec3.add(center, half), yaw: yawOf(forward) };
    });
    this.holds = [...world.query(Vault, WorldMatrix)].flatMap(([, { rows, ...shape }, { current }]) => {
      const { point, direction } = placedBy(current);
      return vaultHolds(shape, rows).map(({ kind, position, normal, along }) => ({
        kind,
        position: point(position),
        normal: direction(normal),
        along: direction(along),
      }));
    });
    this.walls = [...world.query(Vault, WorldMatrix)].map(([, { depth, ...shape }, { current }]) => {
      const { point, local } = placedBy(current);
      const wall = vaultWall(shape, depth);
      return {
        clear(position, margin) {
          const inside = local(position);
          wall.clear(inside, margin);
          vec3.copy(point(inside), position);
        },
      };
    });
  }

  /** 把场景标出来的位置登记给怪物占。 */
  offerSlots(world: World, board: SlotBoard): void {
    for (const [, mark, { current }] of world.query(SceneSlot, WorldMatrix)) {
      for (let i = 0; i < mark.count; i++) {
        const pose = slotPose(mark, current, (i / mark.count) * 2 * Math.PI);
        board.add({ kind: mark.kind, open: () => true, read: () => pose });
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

function slotPose({ radius, facing }: SlotMark, matrix: Float32Array, angle: number): SlotPose {
  const turn = quat.fromMat(matrix);
  const outward = [Math.cos(angle), 0, -Math.sin(angle)];
  const directions = { up: UP, down: [0, -1, 0], out: outward, in: vec3.negate(outward) };
  const up = vec3.normalize(rotate(directions[facing], turn));
  const offset = rotate(vec3.scale(outward, radius), turn);
  const position: Vec3 = vec3.add([matrix[12], matrix[13], matrix[14]], offset);
  // 贴在墙上时头朝天，趴在平面上时朝实体的前方
  const forward = Math.abs(up[1]) > LEVEL ? rotate([0, 0, 1], turn) : [...UP];
  return { position, up, forward };
}
