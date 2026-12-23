import type { Plugin } from '#engine';
import { ExposureZone, PlayerStart } from './components.ts';

export { PlayerStart } from './components.ts';
export { adaptExposure, exposureOffsetAt } from './exposure.ts';

/** 场景搭建：场景里的标记和程序化模型生成器。 */
export const worldPlugin: Plugin = {
  name: 'world',
  setup: ({ registerComponent }) => {
    registerComponent(PlayerStart);
    registerComponent(ExposureZone);
  },
};
