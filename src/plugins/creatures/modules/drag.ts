import { z } from 'zod';
import { SpringBank } from '../dynamics/springBank.ts';
import type { ChannelLayout } from '../rig/channels.ts';

/** 挂在身上的硬件（壳、门、烟囱）跟不上身体：身体先动，它晚一点才到，到了还要晃一两下。 */
export const dragSchema = z.strictObject({
  channel: z.string(),
  /** 跟着哪个通道。 */
  source: z.string(),
  /** 1 是完全留在原地再追上来，0.3 是只落后三成。 */
  amount: z.number(),
  /** 落后多少再乘哪个通道的值：水越满，晃得越厉害。 */
  by: z.string().optional(),
  frequency: z.number().positive(),
  damping: z.number().positive(),
});

export type DragConfig = z.output<typeof dragSchema>;

export class Drag {
  private readonly links: readonly {
    readonly channel: number;
    readonly source: number;
    readonly amount: number;
    readonly by: number | undefined;
  }[];
  private readonly springs: SpringBank;
  private readonly goal: Float64Array;

  constructor(configs: readonly DragConfig[], channels: ChannelLayout) {
    this.links = configs.map(({ channel, source, amount, by }) => ({
      channel: channels.indexOf(channel),
      source: channels.indexOf(source),
      amount,
      by: by === undefined ? undefined : channels.indexOf(by),
    }));
    this.goal = new Float64Array(configs.length);
    const unlimited = configs.map(() => Infinity);
    this.springs = new SpringBank(
      configs.map(({ frequency, damping }) => ({ frequency, damping, response: 0 })),
      unlimited.map((value) => -value),
      unlimited,
    );
  }

  /** values 是身体此刻的实际值。 */
  add(target: Float64Array, values: ArrayLike<number>, dt: number): void {
    this.links.forEach(({ source }, i) => {
      this.goal[i] = values[source];
    });
    this.springs.update(this.goal, dt);
    this.links.forEach(({ channel, amount, by }, i) => {
      const share = by === undefined ? amount : amount * target[by];
      target[channel] += (this.springs.value[i] - this.goal[i]) * share;
    });
  }

  /** 已经跟身体到齐，不留落差。 */
  reset(values: ArrayLike<number>): void {
    this.links.forEach(({ source }, i) => {
      this.goal[i] = values[source];
    });
    this.springs.reset(this.goal);
  }
}
