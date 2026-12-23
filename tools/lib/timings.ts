import type { GpuTimings } from '../../src/app/automation.ts';
import type { GpuLoad } from './gpuLoad.ts';

/** RTX 3060 Ti 满载时在 1700 以上；掉到这下面就是在省电，量出来偏慢。 */
const MIN_CLOCK_MHZ = 1600;
/** 桌面、远程控制平时占 3% 上下。 */
const MAX_RIVAL_PERCENT = 8;

export function isDisturbed({ clock, rival }: GpuLoad): boolean {
  return clock < MIN_CLOCK_MHZ || rival.percent > MAX_RIVAL_PERCENT;
}

/** 几轮的整帧和每个 pass 各取中位数。 */
export function medianTimings(rounds: readonly GpuTimings[]): GpuTimings {
  const names = new Set(rounds.flatMap(({ passes }) => Object.keys(passes)));
  const passes = [...names].map((name) => [name, median(rounds.map((round) => round.passes[name] ?? 0))]);
  return { frame: median(rounds.map(({ frame }) => frame)), passes: Object.fromEntries(passes) };
}

/** pass 名点号前面是模块；各模块加起来，从大到小。 */
export function byModule(passes: GpuTimings['passes']): [string, number][] {
  const totals = new Map<string, number>();
  for (const [name, ms] of Object.entries(passes)) {
    const module = name.split('.')[0];
    totals.set(module, (totals.get(module) ?? 0) + ms);
  }
  return [...totals].toSorted(([, a], [, b]) => b - a);
}

export function spread(values: readonly number[]): string {
  return `最小 ${Math.min(...values).toFixed(2)}，最大 ${Math.max(...values).toFixed(2)}`;
}

function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
