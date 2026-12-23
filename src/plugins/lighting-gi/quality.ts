import type { PerTier } from '#engine';

/** 逐像素追漫反射光线的参数。 */
export interface GatherQuality {
  /** 射光线的分辨率相对渲染分辨率缩小几倍。1 时不做空间降噪，只适合静止累积。 */
  readonly divisor: 1 | 2 | 4;
  readonly rays: number;
  /** 光线真实反弹几次，之后查探针。 */
  readonly bounces: number;
  readonly longestHistory: number;
  /** 单条光线亮度的上限（已预曝光）。 */
  readonly brightestSample: number;
}

export interface OcclusionQuality {
  readonly slices: number;
  readonly steps: number;
  /** 米。逐像素追光线时大范围的遮挡已经算过，这里只补细缝，半径要小。 */
  readonly radius: number;
}

export interface ReflectionQuality {
  /** 反射光线相对渲染分辨率缩小几倍。 */
  readonly divisor: 1 | 2;
  /** 比这更粗糙的表面直接用探针，不射光线。 */
  readonly maxRoughness: number;
  readonly screenSteps: number;
  /** 光线真实反弹几次，之后查探针。 */
  readonly bounces: number;
  readonly longestHistory: number;
}

export interface LightingGiQuality {
  /** 光追低模允许的误差，米。 */
  readonly proxyError: number;
  /** 画面里的模型换粗一级后最多再偏几个像素，和引擎同一档的 lodPixelError 一致。 */
  readonly lodPixelError: number;
  /** 每个探针每次更新射多少条光线，不超过 256。 */
  readonly raysPerProbe: number;
  /** 平时每帧更新几个探针。 */
  readonly probesPerFrame: number;
  /** 切镜头后有大量空探针时，每帧最多更新几个。 */
  readonly coldProbesPerFrame: number;
  /** 没有就直接用探针给像素上光：最省，但灯附近会有亮斑，薄板背后会漏一点。 */
  readonly gather?: GatherQuality;
  /** 没有就不算：截图档的逐像素光线已经包含全部遮挡。 */
  readonly occlusion?: OcclusionQuality;
  readonly reflections: ReflectionQuality;
}

export const LIGHTING_GI_QUALITY: PerTier<LightingGiQuality> = {
  low: {
    proxyError: 0.02,
    lodPixelError: 2,
    raysPerProbe: 64,
    probesPerFrame: 256,
    coldProbesPerFrame: 1024,
    occlusion: { slices: 1, steps: 3, radius: 0.8 },
    reflections: { divisor: 2, maxRoughness: 0.35, screenSteps: 32, bounces: 1, longestHistory: 24 },
  },
  medium: {
    proxyError: 0.01,
    lodPixelError: 1.5,
    raysPerProbe: 64,
    probesPerFrame: 256,
    coldProbesPerFrame: 2048,
    gather: { divisor: 4, rays: 1, bounces: 1, longestHistory: 48, brightestSample: 6 },
    occlusion: { slices: 1, steps: 4, radius: 0.3 },
    reflections: { divisor: 2, maxRoughness: 0.45, screenSteps: 48, bounces: 1, longestHistory: 32 },
  },
  high: {
    proxyError: 0.01,
    lodPixelError: 1,
    raysPerProbe: 64,
    probesPerFrame: 512,
    coldProbesPerFrame: 4096,
    gather: { divisor: 4, rays: 1, bounces: 1, longestHistory: 32, brightestSample: 8 },
    occlusion: { slices: 2, steps: 4, radius: 0.3 },
    reflections: { divisor: 2, maxRoughness: 0.55, screenSteps: 64, bounces: 1, longestHistory: 32 },
  },
  capture: {
    proxyError: 0.004,
    lodPixelError: 0.5,
    raysPerProbe: 256,
    probesPerFrame: 4096,
    coldProbesPerFrame: 8192,
    gather: { divisor: 1, rays: 2, bounces: 3, longestHistory: 64, brightestSample: 60 },
    reflections: { divisor: 1, maxRoughness: 1, screenSteps: 128, bounces: 2, longestHistory: 64 },
  },
};
