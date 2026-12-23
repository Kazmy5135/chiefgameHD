import { z } from 'zod';
import { isSheltered } from '../creature/surroundings.ts';
import { horizontalDistance as gap, type Vec3 } from '../math/vector.ts';
import type { BehaviorConfig } from './behaviorSchema.ts';
import type { Brain, Decision, Driver, Senses } from './brain.ts';
import { type Actor, STAY } from './situation.ts';
import { goTowards } from './steering.ts';

export const ambushSchema = z.strictObject({
  /** 惊动以后依次走过这几处，世界坐标；到了最后一处才照平常那样过。 */
  path: z.array(z.tuple([z.number(), z.number(), z.number()])).min(1),
  /** 猎手离它、或离路上任何一处这么近就惊动，米。挨打也惊动。 */
  rouse: z.number().positive().default(12),
});

export type AmbushOptions = Readonly<z.output<typeof ambushSchema>>;

/** 别处要叫醒它就发这个信号。 */
const ROUSE = 'rouse';
/** 这些状态里走不开，等它自己缓过来。 */
const PINNED = ['tucked', 'down', 'dead', 'busy'];
/** 路上猎手贴到这么近，或者挨了打，就不走了，直接动手，米。 */
const ENGAGE = 3;
/** 拐弯处离这么近就往下一处走，米。 */
const PASSING = 0.6;

/**
 * 埋伏：在起点等着，被惊动了走到该去的地方，再交给平常的行为。
 * 等的时候下雨照样缩壳、喝水，只是看不见人，也一步不挪。
 */
export class Ambush implements Driver {
  private readonly brain: Brain;
  private readonly actor: Actor;
  private readonly entrance: NonNullable<BehaviorConfig['entrance']>;
  private readonly states: BehaviorConfig['states'];
  private readonly ahead: Vec3[];
  private readonly rouse: number;
  private stage: 'waiting' | 'roused' | 'rising' | 'coming' | 'over' = 'waiting';

  constructor(behavior: BehaviorConfig, brain: Brain, actor: Actor, { path, rouse }: AmbushOptions) {
    const { entrance, states } = behavior;
    if (!entrance) throw new Error('行为里没写 entrance，不知道埋伏完怎么走过去');
    for (const state of [entrance.state, entrance.rouse, entrance.arrive]) {
      if (state !== undefined && !(state in states)) throw new Error(`entrance 的状态 ${state} 不存在`);
    }
    this.brain = brain;
    this.actor = actor;
    this.entrance = entrance;
    this.states = states;
    this.ahead = path.map((point) => [...point]);
    this.rouse = rouse;
  }

  get current(): string {
    return this.stage === 'coming' ? this.entrance.state : this.brain.current;
  }

  update(senses: Senses, dt: number): Decision {
    if (this.stage === 'waiting' && this.isRoused(senses)) this.stage = 'roused';
    if (this.stage === 'coming') return this.come(senses, dt);
    if (this.stage === 'over') return this.brain.update(senses, dt);
    const decision = this.wait(senses, dt);
    const pinned = this.actor.player.playing !== undefined || this.actor.mover.mode !== 'walk';
    if (this.stage !== 'waiting' && !pinned && !PINNED.some((tag) => decision.state.tags.includes(tag))) {
      this.setOut();
    }
    return decision;
  }

  /** 能动了：该先醒的先醒，然后上路。 */
  private setOut(): void {
    const { rouse, state } = this.entrance;
    if (this.stage === 'roused' && rouse !== undefined) {
      this.stage = 'rising';
      this.brain.restart(rouse);
      return;
    }
    this.stage = 'coming';
    this.actor.player.setPosture(this.states[state].posture);
  }

  private wait(senses: Senses, dt: number): Decision {
    const here = this.actor.mover.position;
    const world = {
      ...senses.world,
      targets: [],
      // 头顶上的屋檐还算数，远处的就当没有，不然会走过去躲雨。
      shelters: senses.world.shelters.filter((box) => isSheltered([box], here)),
    };
    return { ...this.brain.update({ ...senses, world }, dt), intent: STAY, focus: undefined };
  }

  private come(senses: Senses, dt: number): Decision {
    const { actor, ahead } = this;
    const { targets } = senses.world;
    const from = actor.mover.position;
    const target = targets.toSorted((a, b) => gap(a.position, from) - gap(b.position, from))[0];
    const close = target !== undefined && gap(target.position, from) < ENGAGE + actor.radius;
    while (ahead.length > 1 && gap(ahead[0], from) < PASSING) ahead.shift();
    const { speed, heading } = this.entrance;
    const { intent, remaining } = goTowards({ actor, target }, ahead[0], speed, heading);
    if (close || senses.damage > 0 || (ahead.length === 1 && remaining === 0)) {
      this.stage = 'over';
      this.brain.restart(this.entrance.arrive);
      return this.brain.update(senses, dt);
    }
    return { intent, focus: target, state: this.states[this.entrance.state] };
  }

  private isRoused({ world, signals, damage }: Senses): boolean {
    if (damage > 0 || signals.has(ROUSE)) return true;
    const places = [this.actor.mover.position, ...this.ahead];
    return world.targets.some(({ position }) => places.some((place) => gap(position, place) < this.rouse));
  }
}
