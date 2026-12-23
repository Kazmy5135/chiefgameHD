import type { PerTier } from '#engine';

export interface VfxQuality {
  /**
   * 同时存在的粒子槽，64 的倍数，不超过 65536（排序键里槽号占 16 位）。
   * 用完了后来的特效就不播；多留只占一点显存（每槽 88 字节），耗时只看实际用掉多少。
   */
  readonly particleCapacity: number;
  /** 发射数量的倍数。 */
  readonly particleDensity: number;
  /** 体积雾的体素数：宽、高、深。 */
  readonly fogGrid: readonly [number, number, number];
  /** 上一帧的雾留多少；越大越干净，越小跟得越紧。 */
  readonly fogHistory: number;
  /** 粒子受光时，阴影在它体积内取几个点。 */
  readonly particleShadowSamples: number;
  /** 汽每边缩小几倍来画；1 是不缩。 */
  readonly smokeReduction: number;
}

export const VFX_QUALITY: PerTier<VfxQuality> = {
  low: {
    particleCapacity: 24576,
    particleDensity: 0.5,
    fogGrid: [96, 54, 48],
    fogHistory: 0.9,
    particleShadowSamples: 1,
    smokeReduction: 2,
  },
  medium: {
    particleCapacity: 32768,
    particleDensity: 0.75,
    fogGrid: [128, 72, 64],
    fogHistory: 0.92,
    particleShadowSamples: 2,
    smokeReduction: 2,
  },
  high: {
    particleCapacity: 45056,
    particleDensity: 1,
    fogGrid: [192, 108, 80],
    fogHistory: 0.92,
    particleShadowSamples: 3,
    smokeReduction: 2,
  },
  capture: {
    particleCapacity: 65536,
    particleDensity: 1,
    fogGrid: [320, 180, 128],
    fogHistory: 0.95,
    particleShadowSamples: 8,
    smokeReduction: 1,
  },
};
