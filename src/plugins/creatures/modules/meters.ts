import type { Random } from '#engine';
import { z } from 'zod';
import { compileCondition, type Condition, conditionSchema } from '../behavior/conditions.ts';
import type { Situation } from '../behavior/situation.ts';
import { clamp, lerp } from '../math/scalar.ts';
import type { ChannelLayout } from '../rig/channels.ts';
import { withRightSide } from '../rig/mirror.ts';

/** 量到值的折线，按量从小到大写；两头之外取端点。 */
const curve = z.array(z.tuple([z.number(), z.number()])).min(1);
type Curve = z.output<typeof curve>;

/**
 * 会涨会落的量：水位、炉温、压力、阀门关了多少、破过几次防。
 * 行为用条件 `meter` 读它，身体通过 drive 跟着它变。带 `_l` 的自动生成右侧。
 */
export const meterSchema = z.strictObject({
  range: z.tuple([z.number(), z.number()]).default([0, 1]),
  start: z.number().default(0),
  /** 条件成立时每秒涨多少，几条同时成立就加起来。 */
  flow: z.array(z.strictObject({ rate: z.number(), when: conditionSchema.default({}) })).default([]),
  /** 发生某件事时加上 add，或直接变成 to。chance 是有几成机会算数。 */
  on: z
    .array(
      z
        .strictObject({
          signal: z.string(),
          add: z.number().optional(),
          to: z.number().optional(),
          chance: z.number().min(0).max(1).default(1),
        })
        .refine(({ add, to }) => (add === undefined) !== (to === undefined), 'add 和 to 写且只写一个'),
    )
    .default([]),
  /** 往通道上加多少。by 是再乘哪个通道的值，动作靠它决定这股劲什么时候放出来。 */
  drive: z.array(z.strictObject({ channel: z.string(), curve, by: z.string().optional() })).default([]),
  /** 特效强度跟着走。 */
  emit: z.array(z.strictObject({ emitter: z.string(), curve })).default([]),
});

export type MeterConfig = z.output<typeof meterSchema>;

interface Meter {
  readonly config: MeterConfig;
  readonly flow: readonly { readonly rate: number; readonly condition: Condition }[];
  value: number;
}

interface Drive {
  readonly meter: Meter;
  readonly channel: number;
  readonly by: number | undefined;
  readonly curve: Curve;
}

export class Meters {
  private readonly meters: ReadonlyMap<string, Meter>;
  private readonly drives: readonly Drive[];
  private readonly random: Random;

  constructor(configs: Readonly<Record<string, MeterConfig>>, channels: ChannelLayout, random: Random) {
    this.random = random;
    this.meters = new Map(
      [...withRightSide(configs)].map(([name, config]) => [
        name,
        {
          config,
          flow: config.flow.map(({ rate, when }) => ({ rate, condition: compileCondition(when) })),
          value: config.start,
        },
      ]),
    );
    this.drives = [...this.meters.values()].flatMap((meter) =>
      meter.config.drive.flatMap(({ channel, by, curve }) =>
        channels.match(channel).map((index) => ({
          meter,
          channel: index,
          by: by === undefined ? undefined : channels.indexOf(by),
          curve,
        })),
      ),
    );
  }

  read(name: string): number {
    return this.find(name).value;
  }

  set(name: string, value: number): void {
    const meter = this.find(name);
    meter.value = clamp(value, ...meter.config.range);
  }

  /** 换状态时重新开始计时的条件要知道。 */
  enter(situation: Situation): void {
    for (const { flow } of this.meters.values()) {
      for (const { condition } of flow) condition.enter?.(situation);
    }
  }

  update(situation: Situation): void {
    const { signals } = situation.memory;
    for (const [name, meter] of this.meters) {
      const { flow, config } = meter;
      let next = meter.value;
      for (const { rate, condition } of flow) if (condition.test(situation)) next += rate * situation.dt;
      for (const { signal, add, to, chance } of config.on) {
        if (!signals.has(signal) || (chance < 1 && this.random.next() >= chance)) continue;
        next = to ?? next + add!;
      }
      this.set(name, next);
    }
  }

  add(target: Float64Array): void {
    for (const { meter, channel, by, curve } of this.drives) {
      target[channel] += follow(curve, meter.value) * (by === undefined ? 1 : target[by]);
    }
  }

  emissions(): (readonly [emitter: string, strength: number])[] {
    return [...this.meters.values()].flatMap(({ config, value }) =>
      config.emit.map(({ emitter, curve }) => [emitter, follow(curve, value)] as const),
    );
  }

  private find(name: string): Meter {
    const meter = this.meters.get(name);
    if (!meter) throw new Error(`没有 meter ${name}，已有：${[...this.meters.keys()].join('、')}`);
    return meter;
  }
}

function follow(points: Curve, value: number): number {
  const next = points.findIndex(([at]) => at > value);
  if (next === -1) return points.at(-1)![1];
  if (next === 0) return points[0][1];
  const [from, to] = [points[next - 1], points[next]];
  return lerp(from[1], to[1], (value - from[0]) / (to[0] - from[0]));
}
