import { color, triple } from '#engine';
import { z } from 'zod';

/** 特效自己带的一盏灯：火照亮地面，烧红的接缝映在旁边的铁皮上。亮度跟着 Emitter 的 rate 走。 */
export const effectLightSchema = z.strictObject({
  /** 相对发射器，沿它自己的轴；火的光在火中间，不在喷口。 */
  offset: triple.default([0, 0, 0]),
  color,
  /** 坎德拉。 */
  intensity: z.number().positive(),
  range: z.number().positive(),
  radius: z.number().min(0).default(0.1),
  flicker: z.number().min(0).max(1).default(0),
  /** 亮起来、暗下去各要多少秒。 */
  rise: z.number().min(0).default(0.05),
  fall: z.number().min(0).default(0.2),
  /** 从头播起亮多少秒；不写就一直亮到停喷。 */
  duration: z.number().positive().optional(),
});

export type EffectLight = z.output<typeof effectLightSchema>;
