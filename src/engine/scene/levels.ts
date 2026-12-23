import { z } from 'zod';
import type { WeatherState } from '../weather/weather.ts';

/** 场景里水面和地面的高低，米。 */
export const levelsConfig = z.strictObject({
  /** 平时水面多高；没有水的场景不写。 */
  water: z.number().optional(),
  /** 最低的地面多低，水底、谷底都算；再往下不用算光照，掉出边沿的东西也落在这里。 */
  lowestGround: z.number(),
});
export type LevelsConfig = z.output<typeof levelsConfig>;

/** 没有水时水面取这么低，「高出水面多少」的算法不用分两种写。 */
const NO_WATER = -1e4;

/** 这一刻的高低。着色器里是 `frame.waterLevel` 和 `frame.lowestGround`。 */
export interface Levels {
  readonly hasWater: boolean;
  /** 现在的水面，算上了天气涨的。没有水时低到什么都碰不到。 */
  readonly water: number;
  readonly lowestGround: number;
}

export function levelsAt({ water, lowestGround }: LevelsConfig, weather: WeatherState): Levels {
  const hasWater = water !== undefined;
  return { hasWater, water: hasWater ? water + weather.waterLevel : NO_WATER, lowestGround };
}

/** 高度 y 的地方水有多深，米；在水面以上是 0。踩没踩水、蹚水慢多少都问它。 */
export function waterDepthAt({ water }: Levels, y: number): number {
  return Math.max(water - y, 0);
}
