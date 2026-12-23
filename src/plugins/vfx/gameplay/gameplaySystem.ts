import type { PluginContext, System } from '#engine';
import { GameEventReader, gameState } from '#game';
import type { EffectLibrary } from '../effects/effectLibrary.ts';
import { Butchery } from './butchery.ts';
import { Chain } from './chain.ts';
import { Drips } from './drips.ts';
import { Hits } from './hits.ts';
import { HunterBody } from './hunterBody.ts';
import { Nozzles } from './nozzles.ts';
import { PartMaterials } from './partMaterials.ts';
import type { Reaction } from './reaction.ts';
import { SoftCrown } from './softCrown.ts';
import { ThrownHook } from './thrownHook.ts';

/** 读玩法的状态和事件，放对应的特效。不在玩的时候什么都不做。排在算变换之前，打中当帧就出来。 */
export function createGameplaySystem(context: PluginContext, library: EffectLibrary): System {
  const nozzles = new Nozzles(context, library);
  const reader = new GameEventReader();
  const reactions: readonly Reaction[] = [
    new Hits(new PartMaterials(context.content)),
    new ThrownHook(context.spawn),
    new Chain(),
    new HunterBody(),
    new Butchery(),
    new Drips(),
    new SoftCrown(),
  ];
  return {
    name: 'vfx.gameplay',
    phase: 'procedural',
    update({ world, dt }) {
      nozzles.update(dt);
      const game = gameState(world);
      if (!game) return;
      const events = reader.read(world);
      for (const reaction of reactions) reaction.update({ world, game, events, nozzles, dt });
    },
  };
}
