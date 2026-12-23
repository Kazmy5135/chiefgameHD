import type { Random } from '#engine';
import { z } from 'zod';
import { type Vec3, vec3, yawDirection } from '../math/vector.ts';
import { ACTIVITIES } from './activities.ts';
import type { BehaviorConfig, StateConfig } from './behaviorSchema.ts';
import type { Decision, Driver, Senses } from './brain.ts';
import { build } from './registry.ts';
import { type Activity, type Actor, type Memory, type Situation, STAY } from './situation.ts';

/** 连着演时，中间循环的站姿停多久，秒。 */
export const LINGER = 2;

export const showcaseSchema = z.strictObject({
  /** 状态名或动作名。状态会连同它的站姿、特效一起演。 */
  show: z.string(),
  /**
   * 演完紧接着演这些，整串算一遍：钻出管口、喷汽、缩回去。真打时等到某个信号就走的（如缠中了人），这里也不等演完；循环的站姿停 LINGER 秒。
   * 写状态名的，扑、骑、跳开这些腾空的位移也照做。
   */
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
  /** 腾空的位移；只演动作的没有。 */
  readonly leap: Activity | undefined;
}

/** 演示模式：不想事情，反复做同一个动作，方便逐个看。 */
export class Showcase implements Driver {
  readonly current: string;
  private readonly actor: Actor;
  private readonly options: ShowcaseOptions;
  private readonly random: Random;
  private readonly acts: readonly Act[];
  private readonly rest: number;
  private readonly initial: StateConfig;
  /** 正演到第几个。 */
  private index = 0;
  private wait: number;
  /** 正停在循环的站姿上，还要停多久。 */
  private linger = 0;
  private heading = 1;

  constructor(behavior: BehaviorConfig, actor: Actor, options: ShowcaseOptions, random: Random) {
    const { states, initial } = behavior;
    const { show, then = [], rest = 1 } = options;
    this.actor = actor;
    this.options = options;
    this.random = random;
    this.current = show;
    this.rest = rest;
    this.wait = rest;
    this.initial = states[options.from ?? initial];
    this.acts = [show, ...then].map((name, i) => {
      if (name in states) {
        const state = states[name];
        return { state, motion: [state.enter].flat()[0], leap: i > 0 ? leapOf(state) : undefined };
      }
      const owner = Object.values(states).find(({ enter }) => [enter].flat().includes(name));
      return { state: owner ?? this.initial, motion: name, leap: undefined };
    });
  }

  update(senses: Senses, dt: number): Decision {
    const { world } = senses;
    const { player } = this.actor;
    const { state, motion } = this.acts[0];
    if (motion === undefined) player.setPosture(state.posture);
    else if (player.isLoop(motion)) player.setPosture(motion);
    else this.repeat(senses, dt);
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
  private repeat(senses: Senses, dt: number): void {
    const { player, mover } = this.actor;
    this.linger -= dt;
    // 跳出去的落了地就算完，和打的时候一样不等动作播完
    const landed = this.acts[this.index].leap !== undefined && mover.mode === 'walk';
    const idle = player.playing === undefined && mover.mode !== 'leap';
    const done = landed || (idle && this.linger <= 0);
    const more = player.playCount > 0 && this.index + 1 < this.acts.length;
    if (more) {
      if (done || this.isCut(senses.signals)) this.perform(this.index + 1, senses);
      return;
    }
    if (!done) return;
    // 刚演完先留在动作的结尾，过一半时间再站回去。
    if (player.playCount === 0 || this.wait < this.rest / 2) player.setPosture(this.initial.posture);
    this.wait -= dt;
    if (this.wait > 0) return;
    this.perform(0, senses);
    this.wait = this.rest;
  }

  private isCut(signals: ReadonlySet<string>): boolean {
    const { next } = this.acts[this.index].state;
    return next.some(({ when: { signal } }) => typeof signal === 'string' && signals.has(signal));
  }

  private perform(index: number, senses: Senses): void {
    const { state, motion, leap } = this.acts[index];
    const { player } = this.actor;
    const loops = motion === undefined || player.isLoop(motion);
    this.index = index;
    this.linger = loops ? LINGER : 0;
    player.setPosture(loops ? (motion ?? state.posture) : state.posture);
    if (!loops) player.play(motion);
    leap?.enter?.(this.situation(senses));
  }

  /** 给腾空的活动用；演示时没有冷却、占位这些要记的。 */
  private situation({ world, slots, peers }: Senses): Situation {
    const memory: Memory = {
      state: this.current,
      stateTime: 0,
      signals: new Set(),
      cooldowns: new Map(),
      attacksSince: new Map(),
      arrived: false,
      damageTaken: 0,
      slot: undefined,
    };
    const { actor, random } = this;
    return { actor, memory, world, slots, peers, target: world.targets[0], random, dt: 0 };
  }
}

function leapOf({ tags, do: activity }: StateConfig): Activity | undefined {
  const [entry] = Object.entries(activity ?? {});
  return entry && tags.includes('leaping') ? build(ACTIVITIES, entry[0], entry[1]) : undefined;
}
