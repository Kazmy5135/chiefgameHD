import { color, defineComponent, triple } from '#engine';
import { z } from 'zod';

/** 挂在实体上的特效。沿实体自己的 +Y 喷；`active` 由假变真时从头开始。 */
export const Emitter = defineComponent(
  'Emitter',
  z.strictObject({
    effect: z.string(),
    /** 发射量的倍数。 */
    rate: z.number().min(0).default(1),
    active: z.boolean().default(true),
    /** 每隔多少秒从头再播一次；不写就只播一次。隔一会儿喷一口的管子用它。 */
    repeat: z.number().positive().optional(),
  }),
);

/**
 * 一团固定位置的雾：管口周围的汽、檐下积着的烟、泥沼面上的一片白。
 * 大而没有明确形状的汽用它，比粒子便宜，也能被光柱穿过。
 */
export const FogBank = defineComponent(
  'FogBank',
  z.strictObject({
    /** 椭球的三个直径，米，沿实体自己的轴。 */
    size: triple,
    /** 正中间的消光系数，1/米。 */
    density: z.number().min(0),
    color: color.default([1, 1, 1]),
    /** 四周漫射来的光算多少；屋里想让光柱从黑里跳出来就调低。 */
    ambient: z.number().min(0).max(1).default(1),
    /** 被噪声咬碎的程度，0 是光滑的一团。 */
    breakup: z.number().min(0).max(1).default(0.7),
    /** 噪声往上滚的速度，米/秒。 */
    rise: z.number().default(0.3),
    /** 浓度跟着天气的蒸汽量走多少。 */
    steam: z.number().min(0).max(1).default(1),
  }),
);
