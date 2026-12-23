import type { Plugin } from '#engine';
import { AudioSystem } from './audioSystem.ts';

export type { VolumeName, Volumes } from './mix/desk.ts';
export { setVolume, volumes } from './volumes.ts';

/** 声音。读 `#game` 的状态和事件，自己合成，不引用别的插件。 */
export const audioPlugin: Plugin = {
  name: 'audio',
  setup: ({ systems, content }) => systems.add(new AudioSystem(content)),
};
