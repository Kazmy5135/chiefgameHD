import { mat4, type Mat4 } from 'wgpu-matrix';
import type { Entity, World } from '../ecs/world.ts';
import { WorldMatrix, type Shelter, type Solid, type Walkable } from './components.ts';

export type BoxComponent = typeof Shelter | typeof Solid | typeof Walkable;

/** 摆在世界里的一个盒子，查询要用的都先算好。 */
export interface PlacedBox {
  readonly entity: Entity;
  readonly size: readonly number[];
  /** 从世界到盒子自己的空间。 */
  readonly inverse: Mat4;
  readonly x: number;
  readonly z: number;
  /** 离中心的水平距离超过它，就一定不在盒子上。 */
  readonly reach: number;
}

const known = new WeakMap<World, Map<string, readonly PlacedBox[]>>();

/** 世界矩阵更新后调用，下次查询重新算。 */
export function forgetPlacedBoxes(world: World): void {
  known.delete(world);
}

/** 带这种盒子的全部实体。一帧里要查几百次，矩阵只在第一次算。 */
export function placedBoxes(world: World, component: BoxComponent): readonly PlacedBox[] {
  let byComponent = known.get(world);
  if (!byComponent) known.set(world, (byComponent = new Map()));
  let boxes = byComponent.get(component.name);
  if (!boxes) {
    boxes = [...world.query(component, WorldMatrix)].map(([entity, { size }, { current }]) => ({
      entity,
      size,
      inverse: mat4.inverse(current),
      x: current[12],
      z: current[14],
      reach: (Math.hypot(...size) / 2) * Math.max(...mat4.getScaling(current)),
    }));
    byComponent.set(component.name, boxes);
  }
  return boxes;
}
