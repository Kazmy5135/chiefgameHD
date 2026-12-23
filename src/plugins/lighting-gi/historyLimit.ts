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

/** 积累了 settledFrames 帧的格子，每 period 帧才追一次光线，见 shaders/common/rest.wgsl。 */
export type RestSchedule = readonly [settledFrames: number, period: number];

export const NEVER_REST: RestSchedule = [0, 1];

/** 历史还没放满就一直追：刚切镜头时早几帧不准，要尽快换掉。截图累积时每帧都要，平均才准。 */
export function restSchedule(wanted: RestSchedule, limit: number, longest: number): RestSchedule {
  return limit === longest ? wanted : NEVER_REST;
}
