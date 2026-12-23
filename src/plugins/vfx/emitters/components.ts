import { color, defineComponent, triple } from '#engine';
import { z } from 'zod';

/** 和引擎的 Emitter 挂在一起：每隔多少秒从头再喷一次。隔一会儿喷一口的管子用它。 */
export const Replay = defineComponent('Replay', z.strictObject({ every: z.number().positive() }));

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
    /** 噪声的花纹多大，米。水面上一大片薄汽要几米，管口一小团用默认的。 */
    grain: z.number().positive().default(0.625),
    /** 撕成一缕一缕、中间露空的程度；0 是整团连着的。 */
    wisps: z.number().min(0).max(1).default(0),
    /** 噪声往上滚的速度，米/秒。 */
    rise: z.number().default(0.3),
    /** 浓度跟着天气的蒸汽量走多少。 */
    steam: z.number().min(0).max(1).default(1),
  }),
);
