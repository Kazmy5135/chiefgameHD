import type { Score } from './history.ts';

export type Trend = 'better' | 'worse' | 'same';

export interface MetricRow {
  readonly label: string;
  readonly value: string;
  /** 和上次记录比变了多少，带正负号；没有记录时为空。 */
  readonly change: string;
  readonly trend: Trend;
}

interface Metric {
  readonly key: keyof Score;
  readonly label: string;
  readonly digits: number;
  readonly isHigherBetter: boolean;
  /** 变化小于它算没变：换种子、换显卡也会有这么大的浮动。 */
  readonly tolerance: number;
}

const METRICS: readonly Metric[] = [
  { key: 'colorDifference', label: '平均色差', digits: 1, isHigherBetter: false, tolerance: 0.2 },
  { key: 'blockDifference', label: '大块色差', digits: 1, isHigherBetter: false, tolerance: 0.2 },
  { key: 'sampleDifference', label: '取样点', digits: 1, isHigherBetter: false, tolerance: 0.4 },
  { key: 'similarity', label: '结构相似', digits: 3, isHigherBetter: true, tolerance: 0.004 },
];

/** 一个机位的各项分数，和上次记录的比。 */
export function judge(current: Score, previous: Score | undefined): MetricRow[] {
  return METRICS.flatMap(({ key, label, digits, isHigherBetter, tolerance }) => {
    const value = current[key];
    if (value === undefined) return [];
    const before = previous?.[key];
    const delta = before === undefined ? 0 : value - before;
    const isBetter = delta > 0 === isHigherBetter;
    const trend: Trend = Math.abs(delta) < tolerance ? 'same' : isBetter ? 'better' : 'worse';
    const change = before === undefined ? '' : `${delta >= 0 ? '+' : ''}${delta.toFixed(digits)}`;
    return [{ label, value: value.toFixed(digits), change, trend }];
  });
}
