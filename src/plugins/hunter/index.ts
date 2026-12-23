import type { Plugin } from '#engine';
import { BodySystem } from './bridge/bodySystem.ts';
import { skeletonGenerator } from './bridge/skeletonModel.ts';
import { HunterBody } from './bridge/components.ts';

export { HunterBody } from './bridge/components.ts';

/** 主角的动作：读玩法的人物状态，摆骨架。不改移动，不算伤害。 */
export const hunterPlugin: Plugin = {
  name: 'hunter',
  setup: (context) => {
    context.registerComponent(HunterBody);
    context.modelGenerators.register('hunter_skeleton', skeletonGenerator(context.content));
    for (const system of new BodySystem(context).systems) context.systems.add(system);
  },
};
