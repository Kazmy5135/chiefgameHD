import {
  type Entity,
  type PluginContext,
  type System,
  type SystemContext,
  Transform,
  type World,
} from '#engine';
import { horizontalDistance } from '../math/vector.ts';
import { Body, CreatureExhibit, type Exhibit, Exhibited } from './components.ts';

/** 展台：配置一变就换上新的那只。排在怪物模拟之前，当步就能动。 */
export class ExhibitSystem implements System {
  readonly name = 'creatures.exhibit';
  readonly phase = 'fixed';
  private readonly context: PluginContext;

  constructor(context: PluginContext) {
    this.context = context;
  }

  update({ world }: SystemContext): void {
    for (const [stand, config] of [...world.query(CreatureExhibit)]) {
      const current = world.get(stand, Exhibited);
      if (current?.config === config && !hasStrayed(world, stand, current)) continue;
      if (current) this.context.despawn(current.entity);
      const { creature, slot, meters, show, then, rest, from, walk } = config;
      const showcase = { show, then, rest, from, walk };
      const entity = this.context.spawn({
        name: `exhibit_${creature}`,
        prefab: `prefabs/creatures/${creature}`,
        components: { Creature: { slot, meters, showcase } },
      });
      const { position, rotation } = world.require(stand, Transform);
      const placed = world.require(entity, Transform);
      placed.position.set(position);
      placed.rotation.set(rotation);
      world.set(stand, Exhibited, { config, entity });
    }
  }
}

/** 动作演到一半不打断。 */
function hasStrayed(world: World, stand: Entity, { config, entity }: Exhibit): boolean {
  const { position } = world.require(stand, Transform);
  const body = world.get(entity, Body);
  if (!body || body.creature.player.playing !== undefined) return false;
  return horizontalDistance([...position], body.creature.mover.position) > config.leash;
}
