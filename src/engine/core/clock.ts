export const FIXED_STEP = 1 / 60;
/** 一帧最多走这么多步，补不上的时间丢掉：游戏慢下来一点，不会越追越慢。低于 30 帧才会碰到。 */
const MAX_STEPS_PER_FRAME = 2;

/** 固定时间步：玩法和物理按 1/60 秒推进，画面在两步之间插值。 */
export class Clock {
  /** 模拟时间，秒。 */
  time = 0;
  /** 画面处在上一步和这一步之间的位置，0–1。 */
  alpha = 1;
  private accumulator = 0;

  reset(): void {
    this.time = 0;
    this.alpha = 1;
    this.accumulator = 0;
  }

  /** 返回这一帧要走几步。 */
  advance(elapsed: number): number {
    this.accumulator = Math.min(this.accumulator + elapsed, FIXED_STEP * MAX_STEPS_PER_FRAME);
    const steps = Math.floor(this.accumulator / FIXED_STEP + 1e-6);
    this.accumulator = Math.max(0, this.accumulator - steps * FIXED_STEP);
    this.time += steps * FIXED_STEP;
    this.alpha = this.accumulator / FIXED_STEP;
    return steps;
  }
}
