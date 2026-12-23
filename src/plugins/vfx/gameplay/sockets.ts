import { ModelInstance, Parent, type Entity, type World } from '#engine';

export interface Socket {
  /** 带模型的那个实体：owner 自己，或者它身上的一件，隔几层都行。 */
  readonly entity: Entity;
  /** 节点在模型里排第几。 */
  readonly index: number;
}

/** 在一个角色身上找叫 name 的节点。模型还没载完、或者没留这个点，就没有。 */
export function socketOn(world: World, owner: Entity, name: string): Socket | undefined {
  for (const [entity, { asset }] of world.query(ModelInstance)) {
    if (!belongsTo(world, entity, owner)) continue;
    const index = asset.nodes.findIndex((node) => node.name === name);
    if (index >= 0) return { entity, index };
  }
  return undefined;
}

function belongsTo(world: World, entity: Entity, owner: Entity): boolean {
  let at: Entity | undefined = entity;
  while (at !== undefined && at !== owner) at = world.get(at, Parent);
  return at === owner;
}
