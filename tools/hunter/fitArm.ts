import { Pose, type Rig, vec3 } from '../../src/plugins/creatures/kit.ts';

/** 手该在哪、握着的柄朝哪，站在原地面朝 +Z 的人自己的坐标，米。 */
export interface HandTarget {
  readonly at: readonly [number, number, number];
  /** 柄朝锤头、钩头的方向，不用是单位长。 */
  readonly head: readonly [number, number, number];
  /** 手肘往哪边去；不写就随它。 */
  readonly elbow?: readonly [number, number, number];
}

const CHANNELS = ['swing', 'out', 'twist', 'bend', 'roll'].map((name) => `arm_*.${name}`);
const NAMES = [...CHANNELS, 'hand_*.tilt', 'hand_*.flex'];
/** 平常站着时手臂大致这样，从这里起找。 */
const NATURAL = [10, -35, 0, 35, 0, 0, 0];
/** 换个起点再找：自然垂着、朝前平举、举过头、横在身前。 */
const STARTS = [
  NATURAL,
  [90, -30, 0, 60, 0, 0, 0],
  [150, -40, 0, 60, 0, 0, 0],
  [60, 10, 40, 80, 0, 0, 0],
  [60, 0, -40, 80, 0, 0, 0],
];
/** 代价低于它就算找到了。 */
const GOOD = 0.7;
/** 离关节极限留几度，弹簧过冲时不撞上。 */
const MARGIN = 3;
const WEIGHTS = { place: 900, head: 12, elbow: 1.2, still: 0.00025, wrist: 0.0006 };

/**
 * 反求手臂：给定躯干姿势和手要去的地方，找七个手臂通道的值。
 * before 是上一个关键姿态的解，挑离它最近的，手臂在两个姿态之间才不会绕远路。
 */
export function fitArm(
  rig: Rig,
  torso: Readonly<Record<string, number>>,
  side: 'l' | 'r',
  target: HandTarget,
  before: readonly number[] = NATURAL,
): { values: number[]; miss: number; turned: number } {
  const names = NAMES.map((name) => name.replace('*', side));
  const channels = names.map((name) => rig.channels.indexOf(name));
  const [grip, tip] = side === 'r' ? ['hammer', 'hammer_head'] : ['hook_ring', 'hook'];
  const [from, to] = [grip, tip].map((bone) => rig.skeleton.indexOf(bone));
  const held = side === 'r' ? from : to;
  const [shoulder, elbow] = ['upper', 'fore'].map((part) => rig.skeleton.indexOf(`arm_${side}_${part}`));
  const values = Float64Array.from(rig.rest);
  for (const [name, value] of Object.entries(torso)) {
    for (const channel of rig.channels.match(name)) values[channel] = value;
  }
  const pose = new Pose(rig.skeleton);
  const turned = new Float64Array(rig.channels.size);
  const head = vec3.normalize([...target.head]);
  const outward = target.elbow && vec3.normalize([...target.elbow]);

  const measure = (trial: readonly number[]): { cost: number; miss: number; off: number } => {
    channels.forEach((channel, i) => (values[channel] = trial[i]));
    rig.apply(values, turned, pose);
    pose.updateWorld();
    const miss = vec3.distance(pose.worldPosition[held], [...target.at]);
    const pointing = vec3.normalize(vec3.sub(pose.worldPosition[to], pose.worldPosition[from]));
    const off = 1 - vec3.dot(pointing, head);
    const upper = vec3.normalize(vec3.sub(pose.worldPosition[elbow], pose.worldPosition[shoulder]));
    const still = trial.reduce((sum, value, i) => sum + (value - before[i]) ** 2, 0);
    const wrist = trial[5] ** 2 + trial[6] ** 2 + 0.3 * trial[4] ** 2;
    const cost =
      WEIGHTS.place * miss ** 2 +
      WEIGHTS.head * off +
      (outward ? WEIGHTS.elbow * (1 - vec3.dot(upper, outward)) : 0) +
      WEIGHTS.still * still * 0.1 +
      WEIGHTS.wrist * wrist * 0.1;
    return { cost, miss, off };
  };

  const clampTo = (value: number, i: number): number =>
    Math.min(rig.max[channels[i]] - MARGIN, Math.max(rig.min[channels[i]] + MARGIN, value));
  const descend = (start: readonly number[]): { trial: number[]; cost: number } => {
    let trial = start.map(clampTo);
    let { cost } = measure(trial);
    let steps = trial.map(() => 24);
    for (let round = 0; round < 160 && Math.max(...steps) > 0.05; round++) {
      trial.forEach((_, i) => {
        for (const sign of [1, -1]) {
          const next = trial.map((value, j) => (j === i ? clampTo(value + sign * steps[i], i) : value));
          const { cost: tried } = measure(next);
          if (tried >= cost) continue;
          [trial, cost] = [next, tried];
          steps = steps.map((step, j) => (j === i ? step * 1.4 : step));
          return;
        }
        steps[i] *= 0.6;
      });
    }
    return { trial, cost };
  };
  let best = descend(before);
  // 离上一个姿态近的解够好就用它，不然换几个起点重找，免得手臂绕到别扭的一边。
  for (const start of STARTS) {
    if (best.cost < GOOD) break;
    const tried = descend(start);
    if (tried.cost < best.cost) best = tried;
  }
  const { miss, off } = measure(best.trial);
  return {
    values: best.trial.map((value) => Math.round(value)),
    miss,
    turned: (Math.acos(Math.max(-1, 1 - off)) * 180) / Math.PI,
  };
}

export const armChannels = (side: 'l' | 'r'): string[] => NAMES.map((name) => name.replace('*', side));
