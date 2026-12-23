import { type Entity, type PluginContext, type System, type SystemContext, Transform } from '#engine';
import { CreatureExhibit, Exhibited } from './components.ts';

/** 展台：配置一变就换上新的那只。排在怪物模拟之前，当步就能动。 */
export class ExhibitSystem implements System {
  readonly name = 'creatures.exhibit';
  readonly phase = 'fixed';
  private readonly context: PluginContext;

  constructor(context: PluginContext) {
    this.context = context;
  }

  update({ world }: SystemContext): void {
    for (const [stand, { creature, meters, ...showcase }] of [...world.query(CreatureExhibit)]) {
      const key = JSON.stringify({ creature, meters, showcase });
      const current = world.get(stand, Exhibited);
      if (current?.key === key) continue;
      if (current) this.context.despawn(current.entity);
      world.set(stand, Exhibited, { key, entity: this.enter(stand, creature, { meters, showcase }) });
    }
  }

  private enter(stand: Entity, creature: string, options: Record<string, unknown>): Entity {
    const entity = this.context.spawn({
      name: `exhibit_${creature}`,
      prefab: `prefabs/creatures/${creature}`,
      components: { Creature: options },
    });
    const { position, rotation } = this.context.world.require(stand, Transform);
    const placed = this.context.world.require(entity, Transform);
    placed.position.set(position);
    placed.rotation.set(rotation);
    return entity;
  }
}
