import type { FrameContext } from '#engine';

/**
 * 时域滤波这一帧最多信多少帧历史，0 表示历史作废。
 * 刚切镜头时探针还没填满，早几帧的结果不准，所以上限慢慢放开，免得错的亮度拖很久。
 * 截图累积时场景静止，不设上限，等于对全部帧求平均。
 */
export function historyLimit(longest: number, frame: FrameContext, framesSinceCut: number): number {
  if (framesSinceCut === 0) return 0;
  if (frame.accumulation !== undefined) return frame.accumulation + longest;
  return Math.min(longest, 4 + framesSinceCut / 2);
}
