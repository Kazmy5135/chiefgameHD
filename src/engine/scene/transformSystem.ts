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
    for (const [, matrix] of world.query(WorldMatrix)) matrix.previous.set(matrix.current);
    const done = new Set<Entity>();
    for (const [entity, matrix] of world.query(WorldMatrix)) {
      updateMatrix(world, entity, alpha, done);
      matrix.motion = nextMotion(matrix.motion, matrix.previous, matrix.current);
    }
    forgetPlacedBoxes(world);
  },
};

function updateMatrix(world: World, entity: Entity, alpha: number, done: Set<Entity>): Mat4 {
  const { current } = world.require(entity, WorldMatrix);
  if (done.has(entity)) return current;
  done.add(entity);
  const local = localMatrix(world, entity, alpha);
  const parent = world.get(entity, Parent);
  if (parent === undefined) return mat4.copy(local, current);
  const base = updateMatrix(world, parent, alpha, done);
  const node = nodeMatrix(world, entity, parent);
  return mat4.multiply(node ? mat4.multiply(base, node) : base, local, current);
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
