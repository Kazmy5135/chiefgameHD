import { saturate, smoothstep } from './scalar.ts';

/** 到达某个关键姿态的方式。auto 由 Track 按前后关键帧算切线，不在这里。 */
export const EASINGS = {
  linear: saturate,
  /** 慢起快收：蓄力之后甩出去。 */
  in: (t: number) => saturate(t) ** 3,
  /** 快起慢收：收招、重心后到。 */
  out: (t: number) => 1 - (1 - saturate(t)) ** 3,
  inOut: smoothstep,
  /** 前三成时间走完九成：打出的一下。 */
  snap: (t: number) => (1 - 2 ** (-10 * saturate(t))) / (1 - 2 ** -10),
  /** 停在上一个姿态，到点才跳过去；后面的弹簧会把跳变变成一下抽动。 */
  hold: (t: number) => (t >= 1 ? 1 : 0),
} as const;

export type Easing = keyof typeof EASINGS;
export const EASING_NAMES = Object.keys(EASINGS) as [Easing, ...Easing[]];
