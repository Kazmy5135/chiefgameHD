import {
  clamp,
  Inertializer,
  lerp,
  type Motion,
  moveTowards,
  saturate,
  smoothstep,
} from '../../creatures/kit.ts';
import type { HunterDefinition } from '../definition.ts';
import type { ActionState, HunterState } from '../hunterState.ts';

/** 动作被打断、换姿势时用多久过渡，秒。 */
const CUT_BLEND = 0.2;
const POSTURE_BLEND = 0.3;
/** 一下子淋到雨，抬手去挡用多久，秒。 */
const COVER = 0.45;

export interface Beat {
  /** 步子走到一圈的哪儿，0–1。 */
  readonly phase: number;
  /** 走起来几成。 */
  readonly moving: number;
  readonly speed: number;
}

/**
 * 四层叠起来：站姿 → 走跑（节拍跟着脚）→ 淋雨之类的状态 → 一次性动作。
 * 每层只盖自己写了的通道，所以只写上半身的动作，腿和胯照常走。切换一律惯性化混合。
 */
export class Layers {
  readonly target: Float64Array;
  private readonly definition: HunterDefinition;
  private readonly inertializer: Inertializer;
  private clock = 0;
  private posture = '';
  private action: ActionState | undefined;
  /** 状态层让开动作的程度；各状态层此刻盖上几成。 */
  private yielding = 0;
  /** 摆出跑的架势几成。 */
  private running = 0;
  private readonly covering: number[];

  constructor(definition: HunterDefinition) {
    this.definition = definition;
    this.target = Float64Array.from(definition.rig.rest);
    this.covering = definition.config.overlays.map(() => 0);
    this.inertializer = new Inertializer(definition.rig.channels.size);
  }

  update(state: HunterState, beat: Beat, dt: number): Float64Array {
    const { config, rig } = this.definition;
    this.clock += dt;
    this.follow(state);
    this.target.set(rig.rest);
    this.writePosture(beat, dt);
    this.yielding = clamp(this.yielding + (state.action ? dt : -dt) / CUT_BLEND, 0, 1);
    config.overlays.forEach(({ motion, by }, i) => {
      this.covering[i] = moveTowards(this.covering[i], saturate(state[by]), dt / COVER);
      const strength = smoothstep(this.covering[i]) * (1 - smoothstep(this.yielding));
      this.write(this.motion(motion), this.clock, strength);
    });
    if (state.action) this.write(this.motion(state.action.name), state.action.time, 1);
    this.inertializer.update(this.target, dt);
    return this.target;
  }

  /** 换了姿势、换了动作、动作没播完就没了，都从身体此刻的样子接过去。 */
  private follow({ posture, action }: HunterState): void {
    if (posture !== this.posture) {
      if (!(posture in this.definition.config.postures)) throw new Error(`没有姿势 ${posture}`);
      this.inertializer.trigger(POSTURE_BLEND);
      this.posture = posture;
    }
    if (action?.serial !== this.action?.serial) {
      this.inertializer.trigger(action ? this.motion(action.name).config.blend : CUT_BLEND);
    }
    this.action = action;
  }

  private writePosture({ phase, moving, speed }: Beat, dt: number): void {
    const { postures, walkSpeed, runSpeed, gaitBlend } = this.definition.config;
    const { stand, walk, run } = postures[this.posture];
    const goal = run ? moving * saturate((speed - walkSpeed) / (runSpeed - walkSpeed)) : 0;
    this.running = moveTowards(this.running, goal, dt / gaitBlend);
    this.write(this.motion(stand), this.clock, 1);
    if (!walk) return;
    const pace = this.motion(walk);
    this.write(pace, phase * pace.config.duration, moving * saturate(speed / walkSpeed));
    if (!run) return;
    const fast = this.motion(run);
    this.write(fast, phase * fast.config.duration, smoothstep(this.running));
  }

  private write({ config, tracks }: Motion, time: number, weight: number): void {
    if (weight <= 0) return;
    const { loop, duration } = config;
    for (const [channel, track] of tracks) {
      const late = time - (loop ? 0 : this.definition.rig.delays[channel]);
      const at = loop ? ((late % duration) + duration) % duration : late;
      const base = this.target[channel];
      this.target[channel] = lerp(base, track.sample(at, base), weight);
    }
  }

  private motion(name: string): Motion {
    const motion = this.definition.motions.get(name);
    if (!motion) throw new Error(`没有动作 ${name}`);
    return motion;
  }
}
