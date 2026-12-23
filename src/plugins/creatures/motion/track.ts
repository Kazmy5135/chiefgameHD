import { EASINGS, type Easing } from '../math/easing.ts';
import { lerp, saturate } from '../math/scalar.ts';

export interface Key {
  readonly time: number;
  readonly value: number;
  /** 0 用底下姿态的值，1 用这里写的值。动作的开头和结尾靠它接回站姿。 */
  readonly weight: number;
  readonly ease: Easing | 'auto';
}

/** 一个通道的关键帧曲线。 */
export class Track {
  private readonly keys: readonly Key[];
  private readonly slopes: readonly (readonly [value: number, weight: number])[];

  constructor(keys: readonly Key[]) {
    this.keys = keys;
    this.slopes = keys.map((_, i) => [slope(keys, i, 'value'), slope(keys, i, 'weight')]);
  }

  /** 把 base 换成此刻的值。opening 是动作开始时身体真正在哪，开头从它出发，结尾才回到 base。 */
  sample(time: number, base: number, opening = base): number {
    const { keys } = this;
    let i = 0;
    while (i < keys.length - 1 && keys[i + 1].time <= time) i++;
    const from = keys[i];
    const to = keys[i + 1];
    const under = i === 0 && from.weight === 0 ? opening : base;
    if (time <= from.time || to === undefined) return lerp(under, from.value, from.weight);
    const span = to.time - from.time;
    const t = (time - from.time) / span;
    if (to.ease !== 'auto') {
      const eased = EASINGS[to.ease](t);
      return lerp(under, lerp(from.value, to.value, eased), lerp(from.weight, to.weight, eased));
    }
    const value = hermite(from.value, this.slopes[i][0] * span, to.value, this.slopes[i + 1][0] * span, t);
    const weight = hermite(from.weight, this.slopes[i][1] * span, to.weight, this.slopes[i + 1][1] * span, t);
    return lerp(under, value, saturate(weight));
  }
}

/** 单调三次插值的切线：经过中间姿态不停顿，到了极值点正好停住，不会冲出关键姿态。 */
function slope(keys: readonly Key[], i: number, field: 'value' | 'weight'): number {
  const previous = keys[i - 1];
  const current = keys[i];
  const next = keys[i + 1];
  if (!previous || !next) return 0;
  const before = (current[field] - previous[field]) / (current.time - previous.time);
  const after = (next[field] - current[field]) / (next.time - current.time);
  return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
}

function hermite(a: number, slopeA: number, b: number, slopeB: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return a * (2 * t3 - 3 * t2 + 1) + slopeA * (t3 - 2 * t2 + t) + b * (3 * t2 - 2 * t3) + slopeB * (t3 - t2);
}
