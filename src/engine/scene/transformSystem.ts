import { mat4, quat, vec3, type Mat4 } from 'wgpu-matrix';
import type { System } from '../ecs/systems.ts';
import type { Entity, World } from '../ecs/world.ts';
import {
  Attachment,
  Interpolated,
  ModelInstance,
  Name,
  Parent,
  Transform,
  WorldMatrix,
  type WorldMatrixData,
} from './components.ts';
import { nextMotion } from './motion.ts';
import { forgetPlacedBoxes } from './placedBoxes.ts';

/** 每个固定步开始前记下位置，供画面插值。 */
export const snapshotSystem: System = {
  name: 'scene.snapshot',
  phase: 'fixed',
  update: ({ world }) => {
    for (const [, snapshot, transform] of world.query(Interpolated, Transform)) {
      snapshot.position.set(transform.position);
      snapshot.rotation.set(transform.rotation);
    }
  },
};

/** 由层级算出每个实体的世界矩阵。排在骨骼矩阵之后，挂在骨骼上的实体才跟得上这一帧。 */
export const transformSystem: System = {
  name: 'scene.transform',
  phase: 'late',
  update: ({ world, alpha }) => {
    const moved = new Map<Entity, boolean>();
    for (const [entity] of world.query(WorldMatrix)) updateMatrix(world, entity, alpha, moved);
    forgetPlacedBoxes(world);
  },
};

/** 更新实体和它的上级，每个只算一次，记在 moved 里。返回这一帧重算过没有。 */
function updateMatrix(world: World, entity: Entity, alpha: number, moved: Map<Entity, boolean>): boolean {
  const known = moved.get(entity);
  if (known !== undefined) return known;
  const matrix = world.require(entity, WorldMatrix);
  matrix.previous.set(matrix.current);
  const parent = world.get(entity, Parent);
  const hasParentMoved = parent !== undefined && updateMatrix(world, parent, alpha, moved);
  const isMoved = !isPlacedAsBefore(world, entity, matrix) || hasParentMoved;
  moved.set(entity, isMoved);
  if (isMoved) {
    place(world, entity, alpha, matrix.current);
    matrix.motion = nextMotion(matrix.motion, matrix.previous, matrix.current);
  }
  return isMoved;
}

function place(world: World, entity: Entity, alpha: number, out: Mat4): void {
  const local = localMatrix(world, entity, alpha);
  const parent = world.get(entity, Parent);
  if (parent === undefined) {
    mat4.copy(local, out);
    return;
  }
  const base = world.require(parent, WorldMatrix).current;
  const node = nodeMatrix(world, entity, parent);
  mat4.multiply(node ? mat4.multiply(base, node) : base, local, out);
}

/** 上次算矩阵时的位置、旋转、缩放、父实体。每帧都可能变的不记。 */
const placements = new WeakMap<WorldMatrixData, Float32Array>();
const PLACEMENT_FLOATS = 11;

/** 场景里大多数东西从不挪动，和上次一样就不用重算。顺便记下这一次的。 */
function isPlacedAsBefore(world: World, entity: Entity, matrix: WorldMatrixData): boolean {
  // 画面在两步之间插值的、挂在骨头上的，光看自己的变换看不出动没动
  if (world.get(entity, Interpolated) || world.get(entity, Attachment)) {
    placements.delete(matrix);
    return false;
  }
  const { position, rotation, scale } = world.require(entity, Transform);
  const parent = world.get(entity, Parent) ?? 0;
  let known = placements.get(matrix);
  if (known && isSame(known, 0, position) && isSame(known, 3, rotation) && isSame(known, 7, scale)) {
    if (known[10] === parent) return true;
  }
  if (!known) placements.set(matrix, (known = new Float32Array(PLACEMENT_FLOATS)));
  known.set(position, 0);
  known.set(rotation, 3);
  known.set(scale, 7);
  known[10] = parent;
  return false;
}

function isSame(known: Float32Array, from: number, values: ArrayLike<number>): boolean {
  for (let i = 0; i < values.length; i++) if (known[from + i] !== values[i]) return false;
  return true;
}

/** 挂在父实体骨骼上时，那根骨头在模型空间的矩阵。模型还没加载好就先跟着父实体。 */
function nodeMatrix(world: World, entity: Entity, parent: Entity): Mat4 | undefined {
  const attachment = world.get(entity, Attachment);
  const model = world.get(parent, ModelInstance);
  if (!attachment || !model) return undefined;
  const { name, nodes } = model.asset;
  const index = nodes.findIndex((node) => node.name === attachment.node);
  if (index < 0) {
    const known = nodes.map((node) => node.name).join('、');
    throw new Error(`${world.get(entity, Name)}：模型 ${name} 没有节点 ${attachment.node}，它有：${known}`);
  }
  return model.globals.subarray(index * 16, index * 16 + 16);
}

function localMatrix(world: World, entity: Entity, alpha: number): Mat4 {
  const { position, rotation, scale } = world.require(entity, Transform);
  const from = world.get(entity, Interpolated);
  const at = from ? vec3.lerp(from.position, position, alpha) : position;
  const matrix = mat4.fromQuat(from ? quat.slerp(from.rotation, rotation, alpha) : rotation);
  mat4.scale(matrix, scale, matrix);
  return mat4.setTranslation(matrix, at, matrix);
}
