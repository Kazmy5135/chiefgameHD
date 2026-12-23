import type { Plugin } from '#engine';

/** 声音。读 `#game` 的状态和事件，自己合成，不引用别的插件。 */
export const audioPlugin: Plugin = {
  name: 'audio',
  setup: () => undefined,
};
