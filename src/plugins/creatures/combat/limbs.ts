import { z } from 'zod';

/** 能单独打断的肢体，名字和触腕、受击部位相同。它有自己的血，不算进总血。 */
export const limbSchema = z.strictObject({
  health: z.number().positive(),
  /** 连着挨这么多伤害就抓不住，松开几秒；过了没断就又抓回去。 */
  loosen: z.strictObject({ damage: z.number().positive(), seconds: z.number().positive() }),
  /** 断在第几个关节。 */
  cut: z.int().positive(),
});

export type LimbConfig = z.output<typeof limbSchema>;
export type LimbState = 'whole' | 'loose' | 'severed';

interface Limb {
  readonly config: LimbConfig;
  health: number;
  strain: number;
  looseFor: number;
}

/** 各条肢体的伤势。 */
export class Limbs {
  private readonly limbs: ReadonlyMap<string, Limb>;

  constructor(configs: ReadonlyMap<string, LimbConfig>) {
    this.limbs = new Map(
      [...configs].map(([name, config]) => [name, { config, health: config.health, strain: 0, looseFor: 0 }]),
    );
  }

  has(name: string): boolean {
    return this.limbs.has(name);
  }

  state(name: string): LimbState {
    const limb = this.limbs.get(name);
    if (!limb) return 'whole';
    if (limb.health <= 0) return 'severed';
    return limb.looseFor > 0 ? 'loose' : 'whole';
  }

  count(state: LimbState): number {
    return [...this.limbs.keys()].filter((name) => this.state(name) === state).length;
  }

  cutOf(name: string): number {
    return this.limbs.get(name)!.config.cut;
  }

  /** 返回这一下造成的变化。 */
  hurt(name: string, damage: number): LimbState | undefined {
    const limb = this.limbs.get(name)!;
    if (limb.health <= 0) return undefined;
    limb.health -= damage;
    if (limb.health <= 0) return 'severed';
    limb.strain += damage;
    if (limb.strain < limb.config.loosen.damage || limb.looseFor > 0) return undefined;
    limb.strain = 0;
    limb.looseFor = limb.config.loosen.seconds;
    return 'loose';
  }

  sever(name: string): boolean {
    const limb = this.limbs.get(name);
    if (!limb || limb.health <= 0) return false;
    limb.health = 0;
    return true;
  }

  update(dt: number): void {
    for (const limb of this.limbs.values()) limb.looseFor = Math.max(0, limb.looseFor - dt);
  }
}
