import type { Random } from '#engine';
import { z } from 'zod';
import { SmoothNoise } from '../dynamics/noise.ts';
import { lerp, smoothstep } from '../math/scalar.ts';
import type { ChannelLayout } from '../rig/channels.ts';

const base = {
  channel: z.string(),
  amplitude: z.number(),
  /** 强度再乘哪个通道的值，如憋着的压力。 */
  by: z.string().optional(),
};

/** 活着的小动静，叠在一切动作之上。通道 `life` 是总强度。 */
export const lifeSchema = z.discriminatedUnion('kind', [
  /** 呼吸：吸得快呼得慢，每次长短不一。period 秒。delay 让某个部位晚一点跟上，占周期的比例。 */
  z.strictObject({
    kind: z.literal('breath'),
    ...base,
    period: z.number().positive(),
    delay: z.number().default(0),
    /** 只往大里鼓，呼完回到原样；不写就在原样上下来回。 */
    outward: z.boolean().default(false),
  }),
  /** 抽动：隔一阵突然动一下，很快缩回。every 是间隔的上下限，秒。 */
  z.strictObject({
    kind: z.literal('twitch'),
    ...base,
    every: z.tuple([z.number().positive(), z.number().positive()]),
    decay: z.number().positive().default(0.18),
  }),
  /** 不停地慢慢挪。frequency 是每秒换几次方向。 */
  z.strictObject({ kind: z.literal('drift'), ...base, frequency: z.number().positive() }),
]);

export type LifeConfig = z.output<typeof lifeSchema>;

/** 吸气占一次呼吸的比例。 */
const INHALE = 0.38;
/** 每次呼吸的长短出入。 */
const BREATH_VARIATION = 0.18;

type Sign = (dt: number, life: number) => number;

export class LifeSigns {
  private readonly signs: readonly {
    readonly channel: number;
    readonly by: number | undefined;
    readonly advance: Sign;
  }[];
  private readonly random: Random;
  /** 全身共用一个呼吸，各部位只是晚一点跟上。 */
  private readonly breaths = new Map<number, { phase: number; length: number }>();

  constructor(configs: readonly LifeConfig[], channels: ChannelLayout, random: Random) {
    this.random = random;
    this.signs = configs.flatMap((config) =>
      channels.match(config.channel).map((channel) => ({
        channel,
        by: config.by === undefined ? undefined : channels.indexOf(config.by),
        advance: this.createSign(config),
      })),
    );
  }

  add(target: Float64Array, strength: number, dt: number): void {
    // 换动作时的惯性会把强度带到零以下一点。
    const life = Math.max(0, strength);
    for (const breath of this.breaths.values()) this.advanceBreath(breath, dt, life);
    for (const { channel, by, advance } of this.signs) {
      target[channel] += advance(dt, life) * life * (by === undefined ? 1 : target[by]);
    }
  }

  private createSign(config: LifeConfig): Sign {
    switch (config.kind) {
      case 'breath':
        return this.createBreath(config);
      case 'twitch':
        return this.createTwitch(config);
      case 'drift': {
        const noise = new SmoothNoise(this.random.fork());
        return (dt) => config.amplitude * noise.advance(dt, config.frequency);
      }
    }
  }

  private createBreath({ amplitude, period, delay, outward }: Extract<LifeConfig, { kind: 'breath' }>): Sign {
    const breath = this.breaths.get(period) ?? { phase: this.random.next(), length: period };
    this.breaths.set(period, breath);
    return () => {
      const phase = (breath.phase - delay + 1) % 1;
      const filled =
        phase < INHALE ? smoothstep(phase / INHALE) : 1 - smoothstep((phase - INHALE) / (1 - INHALE));
      return amplitude * (outward ? filled : filled * 2 - 1);
    };
  }

  private advanceBreath(breath: { phase: number; length: number }, dt: number, life: number): void {
    // 用力时呼吸又深又快：强度翻倍，频率约快四成。
    breath.phase += (dt / breath.length) * lerp(0.6, 1, Math.min(life, 1)) * Math.max(1, Math.sqrt(life));
    if (breath.phase < 1) return;
    breath.phase -= 1;
    const [period] = [...this.breaths].find(([, value]) => value === breath)!;
    breath.length = period * (1 + this.random.range(-BREATH_VARIATION, BREATH_VARIATION));
  }

  private createTwitch({ amplitude, every, decay }: Extract<LifeConfig, { kind: 'twitch' }>): Sign {
    const random = this.random.fork();
    let wait = random.range(...every);
    let level = 0;
    return (dt) => {
      wait -= dt;
      level *= Math.exp(-dt / decay);
      if (wait <= 0) {
        level = random.range(0.4, 1) * (random.next() < 0.5 ? -1 : 1);
        wait = random.range(...every);
      }
      return amplitude * level;
    };
  }
}
