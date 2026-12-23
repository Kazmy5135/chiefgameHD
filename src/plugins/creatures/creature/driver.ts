import type { Random } from '#engine';
import { Ambush, type AmbushOptions } from '../behavior/ambush.ts';
import type { BehaviorConfig } from '../behavior/behaviorSchema.ts';
import { Brain, type Driver } from '../behavior/brain.ts';
import { Dormant } from '../behavior/dormant.ts';
import { Showcase, type ShowcaseOptions } from '../behavior/showcase.ts';
import type { Actor } from '../behavior/situation.ts';

/** 谁来控制它：都不写就是平常的行为。 */
export interface DriverOptions {
  readonly showcase?: ShowcaseOptions;
  readonly ambush?: AmbushOptions;
  /** 还没被惊动时摆的站姿，换掉出场状态自己的那个。 */
  readonly posture?: string;
  /** 一直睡着，谁来都不醒。 */
  readonly isDormant?: boolean;
}

export function createDriver(
  config: BehaviorConfig,
  actor: Actor,
  random: Random,
  { showcase, ambush, posture, isDormant }: DriverOptions,
): Driver {
  const behavior = posture ? posedAs(config, posture) : config;
  if (isDormant) return new Dormant(behavior, actor);
  if (showcase) return new Showcase(behavior, actor, showcase, random.fork());
  const brain = new Brain(behavior, actor, random.fork());
  return ambush ? new Ambush(behavior, brain, actor, ambush) : brain;
}

function posedAs(behavior: BehaviorConfig, posture: string): BehaviorConfig {
  const { initial, states } = behavior;
  return { ...behavior, states: { ...states, [initial]: { ...states[initial], posture } } };
}
