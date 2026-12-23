import { type Entity, Name, Parent, Transform, type World } from '#engine';
import { add, type Vec3 } from '../math.ts';

/** 场景里叫这个名字的实体；关卡配置按名字指认，写错了当场报出来。 */
export function findNamed(world: World, name: string): Entity {
  for (const [entity, given] of world.query(Name)) if (given === name) return entity;
  throw new Error(`场景里没有叫 ${name} 的实体`);
}

/** 没有转过、缩放过的父级时，实体在世界里的位置。载入当时就要用，等不到算矩阵。 */
export function placeOf(world: World, entity: Entity): Vec3 {
  const { position } = world.require(entity, Transform);
  const at: Vec3 = [position[0], position[1], position[2]];
  const parent = world.get(entity, Parent);
  return parent === undefined ? at : add(placeOf(world, parent), at);
}
