import type { Random } from '#engine';
import type { MoveIntent } from '../creature/mover.ts';
import type { SlotBoard } from '../creature/slots.ts';
import type { Surroundings, Target } from '../creature/surroundings.ts';
import { ACTIVITIES } from './activities.ts';
import type { BehaviorConfig, StateConfig, TransitionConfig } from './behaviorSchema.ts';
import { compileCondition, type Condition } from './conditions.ts';
import type { Pacing } from './pacing.ts';
import { Prey } from './prey.ts';
import { build } from './registry.ts';
import { type Activity, type Actor, type Memory, type Peer, type Situation, STAY } from './situation.ts';

/** 一步想完之后交给身体的决定。 */
export interface Decision {
  readonly intent: MoveIntent;
  readonly focus: Target | undefined;
  readonly state: StateConfig;
}

/** 一步里身体告诉大脑的。 */
export interface Senses {
  readonly world: Surroundings;
  readonly slots: SlotBoard;
  readonly peers: readonly Peer[];
  /** 轮到谁出手；不写就不用排队。 */
  readonly pacing?: Pacing | undefined;
  /** 上一步以来发生的事。 */
  readonly signals: ReadonlySet<string>;
  /** 上一步以来掉了多少血。 */
  readonly damage: number;
}

/** 控制怪物的一方：平时是行为，演示时是循环播放器。 */
export interface Driver {
  /** 当前状态名，调试和事件用。 */
  readonly current: string;
  update(senses: Senses, dt: number): Decision;
}

interface Option {
  readonly to: string;
  readonly weight: number;
  readonly condition: Condition;
}

interface Transition {
  readonly condition: Condition;
  readonly options: readonly Option[];
  readonly except: readonly string[];
  readonly once: boolean;
}

interface State {
  readonly config: StateConfig;
  readonly activity: Activity | undefined;
  readonly activityName: string | undefined;
  readonly next: readonly Transition[];
}

/** 状态机：数据决定有哪些状态、怎么切；条件和活动是登记好的小部件。 */
export class Brain implements Driver {
  private readonly config: BehaviorConfig;
  private readonly actor: Actor;
  private readonly random: Random;
  private readonly states: ReadonlyMap<string, State>;
  private readonly interrupts: readonly Transition[];
  private readonly spent = new Set<Transition>();
  private readonly memory: Memory;
  private readonly prey: Prey;
  private started = false;

  constructor(config: BehaviorConfig, actor: Actor, random: Random) {
    this.config = config;
    this.actor = actor;
    this.random = random;
    this.prey = new Prey(config.prey);
    this.states = new Map(
      Object.entries(config.states).map(([name, state]) => [name, this.compileState(name, state)]),
    );
    this.interrupts = config.interrupts.map((entry) =>
      this.compileTransition(entry, 'interrupts', entry.except),
    );
    this.memory = {
      state: config.initial,
      stateTime: 0,
      signals: new Set(),
      cooldowns: new Map(),
      attacksSince: new Map(),
      arrived: false,
      damageTaken: 0,
      slot: undefined,
    };
    this.state(config.initial);
  }

  get current(): string {
    return this.memory.state;
  }

  /** 重新进到某个状态，不写就是出场时的；冷却照算。 */
  restart(state = this.config.initial): void {
    this.memory.state = state;
    this.started = false;
  }

  update(senses: Senses, dt: number): Decision {
    this.memory.signals = senses.signals;
    this.memory.damageTaken += senses.damage;
    this.memory.stateTime += dt;
    for (const [name, left] of this.memory.cooldowns) this.memory.cooldowns.set(name, left - dt);
    const situation = this.perceive(senses, dt);
    this.actor.meters.update(situation);
    if (!this.started) {
      this.started = true;
      this.enter(this.memory.state, situation);
    } else {
      const next = this.choose(situation);
      if (next !== undefined) this.enter(next, situation);
    }
    const { config, activity } = this.state(this.memory.state);
    return {
      intent: activity?.update(situation) ?? STAY,
      focus: config.look === 'target' ? situation.target : undefined,
      state: config,
    };
  }

  private perceive({ world, slots, peers, pacing }: Senses, dt: number): Situation {
    const { actor, memory, random } = this;
    const committed = this.state(memory.state).config.tags.includes('attack');
    const target = this.prey.choose(world.targets, actor.mover.position, committed);
    return { actor, memory, world, slots, peers, pacing, target, random, dt };
  }

  private choose(situation: Situation): string | undefined {
    const current = this.state(this.memory.state);
    const interrupts = this.interrupts.filter(
      ({ except }) => !except.some((tag) => current.config.tags.includes(tag)),
    );
    for (const transition of [...interrupts, ...current.next]) {
      if (this.spent.has(transition) || !transition.condition.test(situation)) continue;
      const next = this.pick(transition.options, situation);
      if (next === undefined) continue;
      if (transition.once) this.spent.add(transition);
      return next;
    }
    return undefined;
  }

  private pick(options: readonly Option[], situation: Situation): string | undefined {
    const possible = options.filter(
      ({ to, condition }) =>
        (this.memory.cooldowns.get(this.cooldownKey(to)) ?? 0) <= 0 &&
        condition.test(situation) &&
        this.mayEnter(to, situation),
    );
    let roll = this.random.next() * possible.reduce((sum, { weight }) => sum + weight, 0);
    return possible.find(({ weight }) => (roll -= weight) < 0)?.to;
  }

  /** 讲规矩的怪起手前看看轮没轮到自己；已经在出手的，后半招照样打完。 */
  private mayEnter(name: string, { actor, target, peers, pacing, world }: Situation): boolean {
    if (!pacing || !target || !this.config.polite) return true;
    const attacks = (state: string): boolean => this.state(state).config.tags.includes('attack');
    return !attacks(name) || attacks(this.memory.state) || pacing.allows(target, actor.id, peers, world);
  }

  private enter(name: string, situation: Situation): void {
    const { memory, actor } = this;
    const left = this.state(memory.state).config;
    if (left.cooldown)
      memory.cooldowns.set(this.cooldownKey(memory.state), this.random.range(...left.cooldown));
    const { config, activity, activityName, next } = this.state(name);
    this.countAttack(name, config, left);
    memory.state = name;
    memory.stateTime = 0;
    memory.damageTaken = 0;
    if (memory.slot && actor.mover.mode === 'walk' && activityName !== 'leapToSlot') {
      situation.slots.release(actor.id);
      memory.slot = undefined;
    }
    actor.player.stop(0.2);
    actor.player.setPosture(config.posture);
    if (config.enter !== undefined) actor.player.play(this.oneOf(config.enter));
    for (const transition of [...this.interrupts, ...next]) {
      transition.condition.enter?.(situation);
      for (const { condition } of transition.options) condition.enter?.(situation);
    }
    actor.meters.enter(situation);
    activity?.enter?.(situation);
  }

  /** 起手、打出常分成两个状态，连着的算一招。 */
  private countAttack(name: string, entered: StateConfig, left: StateConfig): void {
    const { attacksSince } = this.memory;
    if (entered.tags.includes('attack') && !left.tags.includes('attack')) {
      for (const [state, count] of attacksSince) attacksSince.set(state, count + 1);
    }
    attacksSince.set(name, 0);
  }

  private cooldownKey(state: string): string {
    return this.state(state).config.group ?? state;
  }

  private oneOf(names: string | readonly string[]): string {
    return typeof names === 'string' ? names : names[Math.floor(this.random.next() * names.length)];
  }

  private state(name: string): State {
    const state = this.states.get(name);
    if (!state) throw new Error(`行为里没有状态 ${name}，已有：${[...this.states.keys()].join('、')}`);
    return state;
  }

  private compileState(name: string, config: StateConfig): State {
    try {
      const [entry] = Object.entries(config.do ?? {});
      return {
        config,
        activityName: entry?.[0],
        activity: entry && build(ACTIVITIES, entry[0], entry[1]),
        next: config.next.map((transition) => this.compileTransition(transition, name)),
      };
    } catch (error) {
      throw new Error(`状态 ${name} 有问题：${(error as Error).message}`, { cause: error });
    }
  }

  private compileTransition(
    config: TransitionConfig,
    where: string,
    except: readonly string[] = [],
  ): Transition {
    const options = typeof config.to === 'string' ? [{ to: config.to, weight: 1, when: {} }] : config.to;
    for (const { to } of options) {
      if (!(to in this.config.states)) throw new Error(`${where} 要去的状态 ${to} 不存在`);
    }
    return {
      condition: compileCondition(config.when),
      options: options.map(({ to, weight, when }) => ({ to, weight, condition: compileCondition(when) })),
      except,
      once: config.once,
    };
  }
}
