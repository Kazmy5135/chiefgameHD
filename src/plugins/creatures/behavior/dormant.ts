import type { BehaviorConfig, StateConfig } from './behaviorSchema.ts';
import type { Decision, Driver } from './brain.ts';
import { type Actor, STAY } from './situation.ts';

/** 一直睡着：停在出场的样子，喘气、晃悠照旧，挨打只晃一下，谁来都不醒。 */
export class Dormant implements Driver {
  readonly current: string;
  private readonly state: StateConfig;

  constructor({ initial, states }: BehaviorConfig, actor: Actor) {
    this.current = initial;
    this.state = states[initial];
    actor.player.setPosture(this.state.posture);
  }

  update(): Decision {
    return { intent: STAY, focus: undefined, state: this.state };
  }
}
