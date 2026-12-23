import type { Plugin } from '#engine';
import { audioPlugin } from './audio/index.ts';
import { creaturesPlugin } from './creatures/index.ts';
import { hunterPlugin } from './hunter/index.ts';
import { lightingGiPlugin } from './lighting-gi/index.ts';
import { materialsPlugin } from './materials/index.ts';
import { vfxPlugin } from './vfx/index.ts';
import { waterRainPlugin } from './water-rain/index.ts';
import { worldPlugin } from './world/index.ts';

/** 按顺序 setup；同一渲染阶段里的 pass 也按这个顺序。 */
export const PLUGINS: readonly Plugin[] = [
  materialsPlugin,
  worldPlugin,
  creaturesPlugin,
  lightingGiPlugin,
  waterRainPlugin,
  vfxPlugin,
  hunterPlugin,
  audioPlugin,
];
