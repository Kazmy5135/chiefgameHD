import type { Plugin } from '#engine';
import { PlayerStart } from './components.ts';

export { PlayerStart } from './components.ts';

/** 场景搭建：场景里的标记和程序化模型生成器。 */
export const worldPlugin: Plugin = {
  name: 'world',
  setup: ({ registerComponent }) => registerComponent(PlayerStart),
};
