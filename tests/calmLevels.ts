import type { Levels } from '../src/engine/scene/levels.ts';

/** 水面平静在 0 的场景，测试里用不着高低时填它。 */
export const LEVELS: Levels = { hasWater: true, water: 0, lowestGround: -0.6 };
