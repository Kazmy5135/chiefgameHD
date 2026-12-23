import { z } from 'zod';
import { isSheltered, RAIN_THRESHOLD, type Surroundings, type Target } from '../creature/surroundings.ts';
import { horizontalDistance, type Vec3 } from '../math/vector.ts';
import type { Peer } from './situation.ts';

const limits = z.strictObject({
  /** 同一时刻最多几只对他出手。 */
  strikers: z.int().min(0),
  /** 上一只收招后，至少隔这么久才轮到下一只，秒。 */
  rest: z.number().min(0).default(0),
});

const spot = z.tuple([z.number(), z.number()]);

export const pacingSchema = limits.extend({
  /** 出手的离他多远以内才算在围攻他，米。 */
  reach: z.number().positive().default(16),
  /** 剩的血不到 health 成时放他一马，改用这一套。 */
  weak: limits.extend({ health: z.number().min(0).max(1) }).optional(),
  /** 这几块地方小怪一概不许动手，留给 Boss：水平范围，[x, z]。 */
  reserved: z.array(z.strictObject({ min: spot, max: spot })).default([]),
  /** 他正淋着雨时改用这一套；不写和平时一样。 */
  scalded: limits.optional(),
});

export type PacingConfig = z.output<typeof pacingSchema>;

/** 带这个标记的状态算在出手。 */
const ATTACK = 'attack';

/**
 * 几只小怪围着一个人时排队出手，别一起上，也别趁他快不行了补刀。
 * 行为里写了 `polite` 的才听它的；Boss 有自己的节奏，但它出手也占一个名额。
 */
export class Pacing {
  private readonly config: PacingConfig;
  /** 每个人身边上次有怪在出手是多久以前，秒。 */
  private readonly quiet = new Map<string, number>();

  constructor(config: PacingConfig) {
    this.config = config;
  }

  update(targets: readonly Target[], peers: readonly Peer[], dt: number): void {
    for (const target of targets) {
      const busy = this.strikers(target, peers) > 0;
      this.quiet.set(target.id, busy ? 0 : (this.quiet.get(target.id) ?? Infinity) + dt);
    }
  }

  /** self 这会儿能不能对 target 起手。 */
  allows(target: Target, self: number, peers: readonly Peer[], world: Surroundings): boolean {
    if (this.config.reserved.some((area) => contains(area, target.position))) return false;
    const { strikers, rest } = this.limitsFor(target, world);
    const others = peers.filter(({ id }) => id !== self);
    return this.strikers(target, others) < strikers && (this.quiet.get(target.id) ?? Infinity) >= rest;
  }

  private limitsFor(target: Target, world: Surroundings): z.output<typeof limits> {
    const { weak, scalded } = this.config;
    const isWet = world.rain > RAIN_THRESHOLD && !isSheltered(world.shelters, target.position);
    if (scalded && isWet) return scalded;
    return weak && (target.healthFraction ?? 1) < weak.health ? weak : this.config;
  }

  private strikers({ position }: Target, peers: readonly Peer[]): number {
    return peers.filter(
      ({ tags, mover }) =>
        tags.includes(ATTACK) && horizontalDistance(mover.position, position) <= this.config.reach,
    ).length;
  }
}

function contains({ min, max }: PacingConfig['reserved'][number], [x, , z]: Readonly<Vec3>): boolean {
  return x >= min[0] && x <= max[0] && z >= min[1] && z <= max[1];
}
