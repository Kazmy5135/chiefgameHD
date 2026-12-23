import type { ResponseTimes } from '../config/rainProfile.ts';

const STEP = 0.1;

/**
 * 跟着雨涨落、但慢半拍的量：积水、檐口的水、水面的骚动。
 * 天气是时间的纯函数，这里也必须是，截图才能直接跳到任意时刻；所以先把一整轮积分好存成表，
 * 并取首尾相接的那个解，相当于这场雨已经下过无数轮。
 */
export class RainResponse {
  private readonly table: Float32Array;
  private readonly step: number;

  constructor(rainAt: (phase: number) => number, period: number, times: ResponseTimes) {
    const count = Math.max(2, Math.round(period / STEP));
    this.step = period / count;
    const rain = Array.from({ length: count }, (_, i) => rainAt((i + 0.5) * this.step));
    const run = (start: number): number[] => {
      const levels = [start];
      for (const amount of rain) levels.push(advance(levels.at(-1)!, amount, times, this.step));
      return levels;
    };
    // 一轮的首尾关系是线性的 end = offset + gain * start，据此直接解出 start = end。
    const offset = run(0)[count];
    const gain = run(1)[count] - offset;
    this.table = Float32Array.from(run(offset / (1 - gain)));
  }

  /** phase 是一轮里的第几秒。 */
  at(phase: number): number {
    const position = phase / this.step;
    const index = Math.min(Math.floor(position), this.table.length - 2);
    const t = position - index;
    return this.table[index] * (1 - t) + this.table[index + 1] * t;
  }
}

/** dx/dt = rain/rise · (1 - x) - (1 - rain)/fall · x 的精确解，步长多大都不会冲过头。 */
function advance(level: number, rain: number, { rise, fall }: ResponseTimes, dt: number): number {
  const gain = rain / rise;
  const total = gain + (1 - rain) / fall;
  const equilibrium = gain / total;
  return equilibrium + (level - equilibrium) * Math.exp(-total * dt);
}
