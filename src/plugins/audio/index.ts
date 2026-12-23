import type { Plugin } from '#engine';
import { AudioSystem } from './audioSystem.ts';

/** 声音。读 `#game` 的状态和事件，音量跟着玩家设置走，不引用别的插件。 */
export const audioPlugin: Plugin = {
  name: 'audio',
  setup: ({ systems, content }) => systems.add(new AudioSystem(content)),
};
