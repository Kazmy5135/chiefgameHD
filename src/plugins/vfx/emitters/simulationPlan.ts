/** 单步太长时力会算不准、粒子会穿墙，所以切开。 */
const MAX_STEP = 1 / 30;
/** 再长就当作卡顿，不补。 */
const MAX_FRAME = 1 / 10;
const WARMUP_STEP = 1 / 15;

export interface SimulationStep {
  readonly dt: number;
  readonly isWarmup: boolean;
}

/** 这一帧要模拟几步。warmup 是需要预先空跑的秒数，只在场景刚出现或跳时刻时大于 0。 */
export function planSteps(dt: number, warmup: number): SimulationStep[] {
  const warmupCount = Math.ceil(warmup / WARMUP_STEP);
  const elapsed = Math.min(dt, MAX_FRAME);
  const count = Math.ceil(elapsed / MAX_STEP - 1e-6);
  return [
    ...repeat(warmupCount, { dt: WARMUP_STEP, isWarmup: true }),
    ...repeat(count, { dt: elapsed / Math.max(count, 1), isWarmup: false }),
  ];
}

function repeat(count: number, step: SimulationStep): SimulationStep[] {
  return Array.from({ length: Math.max(0, count) }, () => step);
}
