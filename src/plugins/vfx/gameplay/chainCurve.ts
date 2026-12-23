import { vec3 } from 'wgpu-matrix';

type Point = readonly [number, number, number];

export interface Slack {
  /** 中间往下坠多少，占两头距离的几成。 */
  readonly sag: number;
  /** 左右甩的幅度，米；phase 是甩到哪了，弧度。 */
  readonly wave: number;
  readonly phase: number;
}

/** 一根链子上来回甩几个弯。 */
const BENDS = 1.5;
const SAMPLES = 48;

/**
 * 从钩尾到手的链子，每隔 spacing 一个点。从钩那头排起：链子是从手里放出去的，靠钩的那几环不动。
 * 最后一截伸进手里，不会短一块。
 */
export function chainCurve(hook: Point, hand: Point, spacing: number, slack: Slack): Point[] {
  const span = vec3.distance(hook, hand);
  const side = vec3.normalize(vec3.cross(vec3.subtract(hand, hook), [0, 1, 0]));
  const at = (t: number): Point => {
    const belly = 4 * t * (1 - t);
    const swing = slack.wave * belly * Math.sin(slack.phase + t * BENDS * Math.PI * 2);
    const fall = slack.sag * span * belly;
    const point = (axis: 0 | 1 | 2): number =>
      hook[axis] + (hand[axis] - hook[axis]) * t + side[axis] * swing - (axis === 1 ? fall : 0);
    return [point(0), point(1), point(2)];
  };
  const points: Point[] = [hook];
  let last = hook;
  for (let i = 1; i <= SAMPLES; i++) {
    const next = at(i / SAMPLES);
    // 走满一截就放一个点，点都在弦上，截与截之间才接得严
    for (let gap = vec3.distance(last, next); gap >= spacing; gap = vec3.distance(last, next)) {
      last = stepTowards(last, next, spacing / gap);
      points.push(last);
    }
  }
  const rest = vec3.distance(last, hand);
  if (rest > spacing * 0.05) points.push(stepTowards(last, hand, spacing / rest));
  return points;
}

function stepTowards(from: Point, to: Point, share: number): Point {
  const step = (axis: 0 | 1 | 2): number => from[axis] + (to[axis] - from[axis]) * share;
  return [step(0), step(1), step(2)];
}
