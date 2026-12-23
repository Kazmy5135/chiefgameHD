import type { Plugin } from '#engine';
import { PlayerStart, Slot, Solid } from './components.ts';

export { PlayerStart } from './components.ts';
export { isSolid } from './solids.ts';

/** 场景搭建：场景里的标记和程序化模型生成器。 */
export const worldPlugin: Plugin = {
  name: 'world',
  setup: ({ registerComponent }) => {
    for (const component of [Slot, Solid, PlayerStart]) registerComponent(component);
  },
};
