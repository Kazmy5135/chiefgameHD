import type { Weather } from '#engine';
import type { RainProfile } from '../config/rainProfile.ts';

/** 着色器里 lib/local_rain.wgsl 的 RainFront，不含干的那块。 */
export type RainFront = Readonly<Record<'reached' | 'thickness' | 'behind' | 'ahead', number>> & {
  readonly heading: readonly [number, number];
};

const LOOK_AHEAD = 0.05;

/**
 * 雨墙扫过全场：雨强从 threshold 涨到最大的那一小段时间里，不是全场一起变大，
 * 而是墙从一头走到另一头，墙后是最大的雨，墙前还是 threshold。其余时候全场一样。
 */
export function rainFrontAt(weather: Weather, time: number, wall: RainProfile['wall']): RainFront {
  const phase = weather.phase(time);
  const { rain } = weather.sample(phase);
  const isRising = weather.sample(phase + LOOK_AHEAD).rain > rain;
  const angle = (wall.heading * Math.PI) / 180;
  const heading = [Math.cos(angle), Math.sin(angle)] as const;
  const { thickness, threshold, start, end } = wall;
  if (!isRising || rain <= threshold) return { heading, thickness, reached: 0, behind: rain, ahead: rain };
  const progress = (rain - threshold) / (1 - threshold);
  return { heading, thickness, reached: start + (end - start) * progress, behind: 1, ahead: threshold };
}
