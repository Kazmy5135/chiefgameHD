import { QUALITY_TIERS, type QualityTier } from '#engine';

/** 从网址参数读出的启动选项，工具脚本靠它控制页面。 */
export interface AppOptions {
  readonly scene: string;
  readonly quality: QualityTier;
  readonly seed: number;
  /** 由工具控制：不自动播放、不显示面板，画布用固定尺寸。 */
  readonly isAutomated: boolean;
}

export function readOptions(search: string): AppOptions {
  const params = new URLSearchParams(search);
  const quality = params.get('quality') ?? 'high';
  if (!isTier(quality)) throw new Error(`没有画质档位 ${quality}，可用：${QUALITY_TIERS.join('、')}`);
  return {
    quality,
    scene: params.get('scene') ?? 'test_bench',
    seed: Number(params.get('seed') ?? 1),
    isAutomated: params.has('automated'),
  };
}

function isTier(value: string): value is QualityTier {
  return (QUALITY_TIERS as readonly string[]).includes(value);
}
