import { z } from 'zod';
import { type Vec3, vec3, yawDirection } from '../math/vector.ts';
import type { BehaviorConfig, StateConfig } from './behaviorSchema.ts';
import type { Decision, Driver, Senses } from './brain.ts';
import { type Actor, STAY } from './situation.ts';

export const showcaseSchema = z.strictObject({
  /** 状态名或动作名。状态会连同它的站姿、特效一起演。 */
  show: z.string(),
  /** 演完紧接着演这些，整串算一遍：钻出管口、喷汽、缩回去。 */
  then: z.array(z.string()).default([]),
  /** 两次之间歇多久，秒。 */
  rest: z.number().min(0).default(1),
  /** 歇的时候是哪个状态的站姿；不写就用出场状态的。平常藏着睡着的怪要另写一个。 */
  from: z.string().optional(),
  /** 一边演一边往前走，米/秒；看步态用。待在能挪的位置上就来回挪。 */
  walk: z.number().optional(),
});

export type ShowcaseOptions = Readonly<z.input<typeof showcaseSchema>>;

/** 要演的一个：在哪个状态里，做什么动作；状态自己没有动作时只摆站姿。 */
interface Act {
  readonly state: StateConfig;
  readonly motion: string | undefined;
}

/** 演示模式：不想事情，反复做同一个动作，方便逐个看。 */
export class Showcase implements Driver {
  readonly current: string;
  private readonly actor: Actor;
  private readonly options: ShowcaseOptions;
  private readonly acts: readonly Act[];
  private readonly rest: number;
  private readonly initial: StateConfig;
  /** 正演到第几个。 */
  private index = 0;
  private wait: number;
  private heading = 1;

  constructor(behavior: BehaviorConfig, actor: Actor, options: ShowcaseOptions) {
    const { states, initial } = behavior;
    const { show, then = [], rest = 1 } = options;
    this.actor = actor;
    this.options = options;
    this.current = show;
    this.rest = rest;
    this.wait = rest;
    this.initial = states[options.from ?? initial];
    this.acts = [show, ...then].map((name) => {
      if (name in states) return { state: states[name], motion: [states[name].enter].flat()[0] };
      const owner = Object.values(states).find(({ enter }) => [enter].flat().includes(name));
      return { state: owner ?? this.initial, motion: name };
    });
  }

  update({ world }: Senses, dt: number): Decision {
    const { player } = this.actor;
    const { state, motion } = this.acts[0];
    if (motion === undefined) player.setPosture(state.posture);
    else if (player.isLoop(motion)) player.setPosture(motion);
    else this.repeat(dt);
    const velocity = this.options.walk && vec3.scale(this.direction(), this.options.walk);
    return {
      intent: velocity ? { velocity } : STAY,
      focus: world.targets[0],
      state: this.acts[this.index].state,
    };
  }

  private direction(): Vec3 {
    const { rail, yaw, atRailStart, atRailEnd } = this.actor.mover;
    if (!rail) return yawDirection(yaw);
    if (atRailStart) this.heading = 1;
    if (atRailEnd) this.heading = -1;
    return vec3.scale(rail, this.heading);
  }

  /** 歇的时候回到平常站姿，动作开始才换成它该接的站姿，这样进出都看得到。 */
  private repeat(dt: number): void {
    const { player } = this.actor;
    if (player.playing !== undefined) return;
    if (player.playCount > 0 && this.index + 1 < this.acts.length) {
      this.perform(this.index + 1);
      return;
    }
    // 刚演完先留在动作的结尾，过一半时间再站回去。
    if (player.playCount === 0 || this.wait < this.rest / 2) player.setPosture(this.initial.posture);
    this.wait -= dt;
    if (this.wait > 0) return;
    this.perform(0);
    this.wait = this.rest;
  }

  private perform(index: number): void {
    const { state, motion } = this.acts[index];
    this.index = index;
    this.actor.player.setPosture(state.posture);
    if (motion !== undefined) this.actor.player.play(motion);
  }
}
