import { z } from 'zod';
import type { HitOutcome } from '../combat/vitals.ts';
import { SpringBank } from '../dynamics/springBank.ts';
import type { Vec3 } from '../math/vector.ts';
import { type ChannelLayout, wildcard } from '../rig/channels.ts';

/** 挨打时身上哪些地方会被带动。力先换到怪物自己的方向：side 往左、up 往上、front 往前。 */
export const recoilSchema = z.strictObject({
  channel: z.string(),
  /** 只有打中这个部位才动，可以带 `*`；不写就打哪都动。 */
  part: z.string().optional(),
  /** 只有打在露出来的弱点上才动。 */
  weak: z.boolean().default(false),
  from: z.enum(['side', 'up', 'front', 'any']),
  /** 每单位冲击给多大的瞬时速度（通道单位/秒）。负值反向。 */
  gain: z.number(),
  frequency: z.number().positive(),
  damping: z.number().positive(),
  /** 最多偏离多少，通道单位。 */
  limit: z.number().positive(),
});

export type RecoilConfig = z.output<typeof recoilSchema>;

/** 受击叠加：不打断正在做的动作，只在上面加一下被撞的晃动。 */
export class Recoil {
  private readonly parts: readonly {
    readonly channel: number;
    readonly config: RecoilConfig;
    readonly answers: (part: string) => boolean;
  }[];
  private readonly springs: SpringBank;
  private readonly goal: Float64Array;

  constructor(configs: readonly RecoilConfig[], channels: ChannelLayout) {
    this.parts = configs.flatMap((config) => {
      const answers = wildcard(config.part ?? '*');
      return channels.match(config.channel).map((channel) => ({ channel, config, answers }));
    });
    this.goal = new Float64Array(this.parts.length);
    this.springs = new SpringBank(
      this.parts.map(({ config: { frequency, damping } }) => ({ frequency, damping, response: 0 })),
      this.parts.map(({ config }) => -config.limit),
      this.parts.map(({ config }) => config.limit),
    );
  }

  /** force 是怪物自己坐标系里的冲击，part 是打中的部位，weak 是打在弱点上。 */
  hit(force: Readonly<Vec3>, { part, weak }: Pick<HitOutcome, 'part' | 'weak'>): void {
    this.parts.forEach(({ config: { from, gain, weak: needsWeak }, answers }, i) => {
      if (!answers(part) || (needsWeak && !weak)) return;
      const [side, up, front] = force;
      const amount = { side, up, front, any: Math.hypot(side, up, front) }[from];
      this.springs.velocity[i] += amount * gain;
    });
  }

  add(target: Float64Array, dt: number): void {
    this.springs.update(this.goal, dt);
    this.parts.forEach(({ channel }, i) => {
      target[channel] += this.springs.value[i];
    });
  }
}
