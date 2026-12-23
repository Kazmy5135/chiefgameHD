import type { HunterActions } from '../../src/plugins/hunter/hunterSchema.ts';
import type { Cue } from './track.ts';

export interface Script {
  readonly cues: readonly Cue[];
  /** 从第几秒看、看多久。 */
  readonly from: number;
  readonly seconds: number;
}

/** 看动作和测试共用的几段戏。 */
export const SCRIPTS: Readonly<Record<string, Script>> = {
  stand: { cues: [], from: 0.5, seconds: 3 },
  walk: { cues: [{ at: 0.2, walk: [0, 3] }], from: 1.5, seconds: 0.8 },
  run: { cues: [{ at: 0.2, walk: [0, 4.8] }], from: 1.5, seconds: 0.64 },
  start_stop: {
    cues: [
      { at: 0.5, walk: [0, 4.8] },
      { at: 1.6, walk: [0, 0] },
    ],
    from: 0.45,
    seconds: 2.2,
  },
  strafe: { cues: [{ at: 0.2, walk: [3, 0] }], from: 1.2, seconds: 0.9 },
  backpedal: { cues: [{ at: 0.2, walk: [0, -2.5] }], from: 1.2, seconds: 0.9 },
  turn: {
    cues: [
      { at: 0.5, yaw: 90 },
      { at: 1.5, yaw: -60 },
    ],
    from: 0.45,
    seconds: 2,
  },
  run_turn: {
    cues: [
      { at: 0.2, walk: [0, 4.8] },
      { at: 1.4, yaw: 90 },
      { at: 2.2, yaw: 180 },
    ],
    from: 1.35,
    seconds: 1.4,
  },
  combo: {
    cues: [
      { at: 0.5, action: 'swing_1' },
      { at: 1.12, action: 'swing_2' },
      { at: 1.74, action: 'swing_3' },
    ],
    from: 0.5,
    seconds: 2.5,
  },
  // 和动作同名的，代替「站着直接做一遍」：玩法里它们前面一定有别的动作
  smash: {
    cues: [
      { at: 0.3, action: 'charge' },
      { at: 1.4, action: 'smash' },
    ],
    from: 0.35,
    seconds: 2.6,
  },
  swing_2: {
    cues: [
      { at: 0.3, action: 'swing_1' },
      { at: 0.85, action: 'swing_2' },
    ],
    from: 0.85,
    seconds: 1.15,
  },
  // 跑着出锤：锤已经在肩上，直接抡
  run_swing: {
    cues: [
      { at: 0.2, walk: [0, 4.8] },
      { at: 1.5, action: 'swing_1' },
      { at: 1.6, walk: [0, 1.5] },
      { at: 2.45, walk: [0, 0] },
    ],
    from: 1.45,
    seconds: 1.4,
  },
  walk_throw: {
    cues: [
      { at: 0.2, walk: [0, 3] },
      { at: 1.2, action: 'hook_throw' },
      { at: 1.44, state: { hookOut: true } },
      { at: 2.1, state: { hookOut: false } },
    ],
    from: 1.2,
    seconds: 1,
  },
  get_up: {
    cues: [
      { at: 0.5, action: 'knockdown' },
      { at: 2, action: 'get_up' },
    ],
    from: 0.5,
    seconds: 2.9,
  },
  climb_out: {
    cues: [
      { at: 0, state: { posture: 'held' } },
      { at: 0.4, action: 'climb_out', state: { posture: 'free' } },
    ],
    from: 0.4,
    seconds: 1.7,
  },
  carry_drop: {
    cues: [
      { at: 0, state: { posture: 'carry' } },
      { at: 0.5, action: 'carry_drop' },
      { at: 0.9, state: { posture: 'free' } },
    ],
    from: 0.45,
    seconds: 1.2,
  },
  carry: {
    cues: [
      { at: 0, state: { posture: 'carry' } },
      { at: 0.3, walk: [0, 2.2] },
    ],
    from: 1.5,
    seconds: 0.95,
  },
  carve: { cues: [{ at: 0.2, state: { posture: 'carve' } }], from: 1, seconds: 1.1 },
  valve: { cues: [{ at: 0.2, state: { posture: 'valve' } }], from: 1, seconds: 1.4 },
  cable: { cues: [{ at: 0.2, state: { posture: 'cable' } }], from: 1, seconds: 1.3 },
  cable_walk: {
    cues: [
      { at: 0.1, state: { posture: 'cable' } },
      { at: 0.3, walk: [0, 1.4] },
    ],
    from: 1.5,
    seconds: 1.05,
  },
  rain: {
    cues: [
      { at: 0.5, state: { wet: 1 } },
      { at: 1.4, walk: [0, 3] },
    ],
    from: 0.5,
    seconds: 2,
  },
  weary: { cues: [{ at: 0.2, state: { tired: 1 } }], from: 0.6, seconds: 2 },
};

/** 剧本里没有的，就当动作名：站着做一遍。 */
export function scriptFor(name: string, actions: HunterActions): Script {
  const script = SCRIPTS[name];
  if (script) return script;
  if (!(name in actions)) throw new Error(`没有剧本也没有动作叫 ${name}`);
  return { cues: [{ at: 0.4, action: name }], from: 0.4, seconds: actions[name].duration + 0.2 };
}
