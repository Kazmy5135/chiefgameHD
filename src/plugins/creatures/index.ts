import type { Plugin } from '#engine';
import { blockoutGenerator } from './bridge/blockoutLook.ts';
import { bodySystem } from './bridge/bodySystem.ts';
import { Creature, CreatureExhibit, Hunter, SlotRail, Vault } from './bridge/components.ts';
import { EncounterSystem } from './bridge/encounterSystem.ts';
import { ExhibitSystem } from './bridge/exhibitSystem.ts';
import { HerdSystem } from './bridge/herdSystem.ts';

export {
  Creature,
  CreatureExhibit,
  type CreatureReport,
  type ExhibitConfig,
  Hunter,
  SlotRail,
  Vault,
} from './bridge/components.ts';
export {
  type ExhibitedCreature,
  type ExhibitItem,
  listExhibits,
  showExhibit,
  viewExhibit,
} from './bridge/exhibits.ts';
export { endEncounter, startEncounter } from './bridge/encounterSystem.ts';
export { creatureReports, hitCreature, listCreatures, signalCreature } from './bridge/interaction.ts';

/** 怪物：行为状态机、程序动画。模拟本身不碰引擎，和引擎打交道的都在 `bridge/`。 */
export const creaturesPlugin: Plugin = {
  name: 'creatures',
  setup: (context) => {
    for (const component of [Creature, CreatureExhibit, Hunter, SlotRail, Vault])
      context.registerComponent(component);
    context.modelGenerators.register('creature_blockout', blockoutGenerator(context.content));
    context.systems.add(new ExhibitSystem(context));
    context.systems.add(new EncounterSystem(context));
    context.systems.add(new HerdSystem(context));
    context.systems.add(bodySystem);
  },
};
