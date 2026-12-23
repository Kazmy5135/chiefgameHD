import { mat4, quat, vec3, type Mat4 } from 'wgpu-matrix';
import type { System, SystemContext } from '../ecs/systems.ts';
import type { Entity, World } from '../ecs/world.ts';
import { Interpolated, Parent, Transform, WorldMatrix } from './components.ts';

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

/** 由层级算出每个实体的世界矩阵。 */
export const transformSystem: System = {
  name: 'scene.transform',
  phase: 'late',
  update: ({ world, alpha }: SystemContext) => {
    for (const [, matrix] of world.query(WorldMatrix)) matrix.previous.set(matrix.current);
    const done = new Set<Entity>();
    for (const [entity] of world.query(WorldMatrix)) updateMatrix(world, entity, alpha, done);
  },
};

function updateMatrix(world: World, entity: Entity, alpha: number, done: Set<Entity>): Mat4 {
  const { current } = world.require(entity, WorldMatrix);
  if (done.has(entity)) return current;
  done.add(entity);
  const local = localMatrix(world, entity, alpha);
  const parent = world.get(entity, Parent);
  if (parent === undefined) current.set(local);
  else mat4.multiply(updateMatrix(world, parent, alpha, done), local, current);
  return current;
}

function localMatrix(world: World, entity: Entity, alpha: number): Mat4 {
  const { position, rotation, scale } = world.require(entity, Transform);
  const from = world.get(entity, Interpolated);
  const at = from ? vec3.lerp(from.position, position, alpha) : position;
  const matrix = mat4.fromQuat(from ? quat.slerp(from.rotation, rotation, alpha) : rotation);
  mat4.scale(matrix, scale, matrix);
  return mat4.setTranslation(matrix, at, matrix);
}
