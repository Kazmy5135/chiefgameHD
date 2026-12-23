import { z } from 'zod';
import { triple } from '../content/values.ts';

/** content/looks/*.json：调色，作用在色调映射之后的显示空间。 */
export const lookConfig = z.strictObject({
  /** 泛光占多少，0–1。 */
  bloom: z.number().min(0).max(1).default(0.06),
  /** 光晕有多宽，0–1。 */
  bloomSpread: z.number().min(0).max(1).default(0.7),
  sharpen: z.number().min(0).max(1).default(0.35),
  vignette: z.number().min(0).max(1).default(0.15),
  contrast: z.number().positive().default(1),
  saturation: z.number().min(0).default(1),
  /** 逐通道的增益、偏移、幂。 */
  slope: triple.default([1, 1, 1]),
  offset: triple.default([0, 0, 0]),
  power: triple.default([1, 1, 1]),
});
export type Look = z.output<typeof lookConfig>;
