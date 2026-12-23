/** 画质档位。high 是目标档（RTX 3060 Ti，1080p 60 帧）；capture 只用来截图，靠多帧累积，不管帧率。 */
export const QUALITY_TIERS = ['low', 'medium', 'high', 'capture'] as const;
export type QualityTier = (typeof QUALITY_TIERS)[number];

/** 每档一份设置。各插件的画质参数也用这个类型，放在自己目录的 quality.ts 里。 */
export type PerTier<T> = Readonly<Record<QualityTier, T>>;

export interface EngineQuality {
  /** 渲染分辨率相对输出分辨率的比例。 */
  readonly renderScale: number;
  readonly sunShadowSize: number;
  /** 每个采样点做几次阴影比较。 */
  readonly shadowSamples: number;
  readonly localShadowSize: number;
  /** 局部灯阴影的总层数：聚光灯占 1 层，点光占 6 层。 */
  readonly localShadowLayers: number;
  /** 天气跳到指定时刻后，先空跑多少帧让时域效果稳定。 */
  readonly warmupFrames: number;
  /** 截图时累积多少帧；1 表示不累积。 */
  readonly accumulatedFrames: number;
}

export const ENGINE_QUALITY: PerTier<EngineQuality> = {
  low: {
    renderScale: 0.67,
    sunShadowSize: 1024,
    shadowSamples: 4,
    localShadowSize: 256,
    localShadowLayers: 6,
    warmupFrames: 16,
    accumulatedFrames: 1,
  },
  medium: {
    renderScale: 0.8,
    sunShadowSize: 1536,
    shadowSamples: 8,
    localShadowSize: 512,
    localShadowLayers: 12,
    warmupFrames: 24,
    accumulatedFrames: 1,
  },
  high: {
    renderScale: 1,
    sunShadowSize: 2048,
    shadowSamples: 12,
    localShadowSize: 512,
    localShadowLayers: 24,
    warmupFrames: 32,
    accumulatedFrames: 1,
  },
  capture: {
    renderScale: 1,
    sunShadowSize: 4096,
    shadowSamples: 32,
    localShadowSize: 1024,
    localShadowLayers: 48,
    warmupFrames: 64,
    accumulatedFrames: 128,
  },
};
