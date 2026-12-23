import type { PerTier } from '#engine';

export interface WaterRainQuality {
  /** 波纹图案的边长，纹素。 */
  readonly patchSize: number;
  readonly causticsSize: number;
  /** 焦散网格每边的格数。 */
  readonly causticsGrid: number;
  /** 推水模拟的格数和每格边长（米），乘积就是窗口大小。 */
  readonly wakeSize: number;
  readonly wakeCell: number;
  /** 水面网格：径向圈数和每圈段数。 */
  readonly meshRings: number;
  readonly meshSegments: number;
  /** 平面反射相对渲染分辨率的比例；0 表示改用屏幕空间反射。 */
  readonly planarScale: number;
  /** 暴雨里倒影全碎了，用不着那么清楚。 */
  readonly stormPlanarScale: number;
  /** 墙上的光纹每几个像素算一次。 */
  readonly bounceStep: 1 | 2;
  /** 沿视线方向取几个倒影样本，越多拉长得越平滑。 */
  readonly reflectionTaps: number;
  /** 暴雨里取几个。 */
  readonly stormReflectionTaps: number;
  readonly shelterSize: number;
  /** 挡雨深度图最多隔多少帧重画，会动的遮挡物靠它更新。 */
  readonly shelterInterval: number;
  /** 水面和光纹每个像素做几次阴影比较；雨丝、水花固定一次。 */
  readonly shadowSamples: number;
  /** 近处一根一根画的雨丝。 */
  readonly streaks: number;
  readonly splashes: number;
  readonly dripSites: number;
}

export const WATER_RAIN_QUALITY: PerTier<WaterRainQuality> = {
  low: {
    patchSize: 256,
    causticsSize: 256,
    causticsGrid: 128,
    wakeSize: 256,
    wakeCell: 0.1,
    meshRings: 96,
    meshSegments: 192,
    planarScale: 0,
    stormPlanarScale: 0,
    bounceStep: 2,
    reflectionTaps: 1,
    stormReflectionTaps: 1,
    shelterSize: 1024,
    shelterInterval: 20,
    shadowSamples: 1,
    streaks: 3000,
    splashes: 800,
    dripSites: 1024,
  },
  medium: {
    patchSize: 512,
    causticsSize: 512,
    causticsGrid: 128,
    wakeSize: 384,
    wakeCell: 0.07,
    meshRings: 128,
    meshSegments: 256,
    planarScale: 0,
    stormPlanarScale: 0,
    bounceStep: 2,
    reflectionTaps: 3,
    stormReflectionTaps: 2,
    shelterSize: 1024,
    shelterInterval: 12,
    shadowSamples: 2,
    streaks: 6000,
    splashes: 1600,
    dripSites: 2048,
  },
  high: {
    patchSize: 512,
    causticsSize: 512,
    causticsGrid: 160,
    wakeSize: 512,
    wakeCell: 0.05,
    meshRings: 160,
    meshSegments: 320,
    planarScale: 0.36,
    stormPlanarScale: 0.22,
    bounceStep: 2,
    reflectionTaps: 5,
    stormReflectionTaps: 3,
    shelterSize: 2048,
    shelterInterval: 8,
    shadowSamples: 4,
    streaks: 10500,
    splashes: 7000,
    dripSites: 4096,
  },
  capture: {
    patchSize: 1024,
    causticsSize: 1024,
    causticsGrid: 512,
    wakeSize: 1024,
    wakeCell: 0.05,
    meshRings: 256,
    meshSegments: 512,
    planarScale: 1,
    stormPlanarScale: 1,
    bounceStep: 1,
    reflectionTaps: 9,
    stormReflectionTaps: 9,
    shelterSize: 4096,
    shelterInterval: 1,
    shadowSamples: 16,
    streaks: 24000,
    splashes: 14000,
    dripSites: 8192,
  },
};

/** 雨丝、水花、滴水按顶点算光，点数多，阴影只比一次。 */
export const DROPLET_DEFINES = { SHADOW_SAMPLES: 1 } as const;
