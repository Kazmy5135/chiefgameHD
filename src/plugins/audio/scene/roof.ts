import type { RoofKind, Soundscape } from '../config.ts';

/** 头顶是什么：不在屋檐下是露天，挨着哪一处就用哪一处的，都不挨着当铁皮。 */
export function roofOver(
  { roofs }: Pick<Soundscape, 'roofs'>,
  position: ArrayLike<number>,
  isSheltered: boolean,
): RoofKind {
  if (!isSheltered) return 'open';
  const near = roofs.find(({ at: [x, z], radius }) => Math.hypot(position[0] - x, position[2] - z) < radius);
  return near?.kind ?? 'tin';
}

/** 雨墙比第一滴大雨晚几秒扫到这里。 */
export function wallDelay({ wall }: Pick<Soundscape, 'wall'>, z: number): number {
  const { from, to, seconds } = wall;
  return Math.min(Math.max((z - from) / (to - from), 0), 1) * seconds;
}

/** 从 before 走到 now 有没有经过 moment；一轮首尾相接，往回跳、跳太远都不算。 */
export function passed(before: number, now: number, moment: number, period: number): boolean {
  const step = (((now - before) % period) + period) % period;
  const until = (((moment - before) % period) + period) % period;
  return step > 0 && step < LONGEST_STEP && until > 0 && until <= step;
}
const LONGEST_STEP = 1;
