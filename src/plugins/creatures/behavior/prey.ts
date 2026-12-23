import { z } from 'zod';
import type { Target } from '../creature/surroundings.ts';
import { horizontalDistance, type Vec3 } from '../math/vector.ts';

/** 几个人里盯谁。 */
export const preySchema = z.strictObject({
  pick: z.enum(['nearest', 'farthest']).default('nearest'),
  /** 只在这么远以内挑，水平距离，米；一个都没有就盯最近的。 */
  within: z.number().positive().default(Infinity),
  /** 别人要更合适这么多米才换过去，免得两个人差不多远时来回换。 */
  margin: z.number().min(0).default(0.6),
});

export type PreyConfig = z.output<typeof preySchema>;

/** 记着正盯谁。招式出到一半不换人。 */
export class Prey {
  private readonly config: PreyConfig;
  private current: string | undefined;

  constructor(config: PreyConfig) {
    this.config = config;
  }

  choose(targets: readonly Target[], from: Readonly<Vec3>, committed: boolean): Target | undefined {
    const current = targets.find(({ id }) => id === this.current);
    if (current && committed) return current;
    const next = this.best(targets, from, current);
    this.current = next?.id;
    return next;
  }

  private best(
    targets: readonly Target[],
    from: Readonly<Vec3>,
    current: Target | undefined,
  ): Target | undefined {
    const { pick, within, margin } = this.config;
    const distance = ({ position }: Target): number => horizontalDistance(position, from);
    const near = targets.filter((target) => distance(target) <= within);
    const sign = pick === 'farthest' && near.length > 0 ? -1 : 1;
    const cost = (target: Target): number => sign * distance(target) - (target === current ? margin : 0);
    const pool = near.length > 0 ? near : targets;
    return [...pool].sort((a, b) => cost(a) - cost(b))[0];
  }
}
