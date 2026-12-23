import { z } from 'zod';

/** 能单独打断的肢体，名字和触腕、受击部位相同。它有自己的血，不算进总血。 */
export const limbSchema = z.strictObject({
  health: z.number().positive(),
  /** 连着挨这么多伤害就抓不住，松开几秒；过了没断就又抓回去。 */
  loosen: z.strictObject({ damage: z.number().positive(), seconds: z.number().positive() }),
  /** 血打光以后还绷着多少秒才断，看得出要断了，底下的人来得及躲；0 当场断。 */
  tear: z.number().min(0).default(0),
  /** 断在第几个关节。 */
  cut: z.int().positive(),
});

export type LimbConfig = z.output<typeof limbSchema>;
export type LimbState = 'whole' | 'loose' | 'tearing' | 'severed';

interface Limb {
  readonly config: LimbConfig;
  health: number;
  strain: number;
  looseFor: number;
  /** 还有多少秒断；没到那一步是 undefined，断了是 0。 */
  tearing: number | undefined;
}

/** 各条肢体的伤势。 */
export class Limbs {
  private readonly limbs: ReadonlyMap<string, Limb>;
  private news: string[] = [];

  constructor(configs: ReadonlyMap<string, LimbConfig>) {
    this.limbs = new Map(
      [...configs].map(([name, config]) => [
        name,
        { config, health: config.health, strain: 0, looseFor: 0, tearing: undefined },
      ]),
    );
  }

  has(name: string): boolean {
    return this.limbs.has(name);
  }

  state(name: string): LimbState {
    const limb = this.limbs.get(name);
    if (!limb) return 'whole';
    if (limb.tearing !== undefined) return limb.tearing > 0 ? 'tearing' : 'severed';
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
    if (limb.tearing !== undefined) return undefined;
    limb.health -= damage;
    if (limb.health <= 0) return this.tear(name, limb.config.tear);
    limb.strain += damage;
    if (limb.strain < limb.config.loosen.damage || limb.looseFor > 0) return undefined;
    limb.strain = 0;
    limb.looseFor = limb.config.loosen.seconds;
    return this.tell(name, 'loose');
  }

  /** 不管还剩多少血，当场断。 */
  sever(name: string): void {
    if (this.has(name) && this.state(name) !== 'severed') this.tear(name, 0);
  }

  /** 上次取过以后的变化，如 `loose`、`loose:arm_l3`；取走就清空。 */
  takeNews(): string[] {
    const { news } = this;
    this.news = [];
    return news;
  }

  update(dt: number): void {
    for (const [name, limb] of this.limbs) {
      limb.looseFor = Math.max(0, limb.looseFor - dt);
      if (!limb.tearing) continue;
      limb.tearing = Math.max(0, limb.tearing - dt);
      if (limb.tearing === 0) this.tell(name, 'severed');
    }
  }

  private tear(name: string, seconds: number): LimbState {
    const limb = this.limbs.get(name)!;
    limb.health = 0;
    limb.tearing = seconds;
    return this.tell(name, seconds > 0 ? 'tearing' : 'severed');
  }

  private tell(name: string, state: LimbState): LimbState {
    this.news.push(state, `${state}:${name}`);
    return state;
  }
}
