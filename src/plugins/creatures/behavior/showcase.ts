import { z } from 'zod';
import { type Vec3, vec3, yawDirection } from '../math/vector.ts';
import type { BehaviorConfig, StateConfig } from './behaviorSchema.ts';
import type { Decision, Driver, Senses } from './brain.ts';
import { type Actor, STAY } from './situation.ts';

export const showcaseSchema = z.strictObject({
  /** 状态名或动作名。状态会连同它的站姿、特效一起演。 */
  show: z.string(),
  /** 两次之间歇多久，秒。 */
  rest: z.number().min(0).default(1),
  /** 歇的时候是哪个状态的站姿；不写就用出场状态的。平常藏着睡着的怪要另写一个。 */
  from: z.string().optional(),
  /** 一边演一边往前走，米/秒；看步态用。待在能挪的位置上就来回挪。 */
  walk: z.number().optional(),
});

export type ShowcaseOptions = Readonly<z.output<typeof showcaseSchema>>;

/** 演示模式：不想事情，反复做同一个动作，方便逐个看。 */
export class Showcase implements Driver {
  readonly current: string;
  private readonly actor: Actor;
  private readonly options: ShowcaseOptions;
  private readonly state: StateConfig;
  private readonly initial: StateConfig;
  private readonly motion: string | undefined;
  private wait: number;
  private heading = 1;

  constructor(behavior: BehaviorConfig, actor: Actor, options: ShowcaseOptions) {
    const { states, initial } = behavior;
    const { show } = options;
    this.actor = actor;
    this.options = options;
    this.current = show;
    this.wait = options.rest;
    this.initial = states[options.from ?? initial];
    const owner = states[show] ?? Object.values(states).find(({ enter }) => [enter].flat().includes(show));
    this.state = owner ?? this.initial;
    this.motion = show in states ? [states[show].enter].flat()[0] : show;
  }

  update({ world }: Senses, dt: number): Decision {
    const { player } = this.actor;
    const { motion } = this;
    if (motion === undefined) player.setPosture(this.state.posture);
    else if (player.isLoop(motion)) player.setPosture(motion);
    else this.repeat(motion, dt);
    const velocity = this.options.walk && vec3.scale(this.direction(), this.options.walk);
    return { intent: velocity ? { velocity } : STAY, focus: world.targets[0], state: this.state };
  }

  private direction(): Vec3 {
    const { rail, yaw, atRailStart, atRailEnd } = this.actor.mover;
    if (!rail) return yawDirection(yaw);
    if (atRailStart) this.heading = 1;
    if (atRailEnd) this.heading = -1;
    return vec3.scale(rail, this.heading);
  }

  /** 歇的时候回到平常站姿，动作开始才换成它该接的站姿，这样进出都看得到。 */
  private repeat(motion: string, dt: number): void {
    const { player } = this.actor;
    if (player.playing !== undefined) return;
    // 刚演完先留在动作的结尾，过一半时间再站回去。
    if (player.playCount === 0 || this.wait < this.options.rest / 2) player.setPosture(this.initial.posture);
    this.wait -= dt;
    if (this.wait > 0) return;
    player.setPosture(this.state.posture);
    player.play(motion);
    this.wait = this.options.rest;
  }
}
