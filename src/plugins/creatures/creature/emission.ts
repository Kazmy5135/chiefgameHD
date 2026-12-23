import { saturate } from '../math/scalar.ts';
import type { ChannelLayout } from '../rig/channels.ts';
import type { CreatureConfig } from './definition.ts';

/** 一处来源要开的特效和强度。 */
export type Emission = readonly [emitter: string, strength: number];

/** 身上各个喷口此刻开多大：状态、积累的量、动作、跟着通道走的，同一个喷口取最强的。 */
export class EmitterMix {
  readonly strengths = new Map<string, number>();
  /** 强度跟着通道走的特效。 */
  private readonly steady: readonly (readonly [emitter: string, channel: number])[];

  constructor(emitters: CreatureConfig['emitters'], channels: ChannelLayout) {
    this.steady = Object.entries(emitters).flatMap(([name, { channel }]) =>
      channel === undefined ? [] : [[name, channels.indexOf(channel)] as const],
    );
  }

  /** rename：肢体断了以后，写给它的喷口换到哪一个。 */
  update(sources: readonly Emission[], values: Float64Array, rename: (emitter: string) => string): void {
    this.strengths.clear();
    const steady = this.steady.map(([name, channel]): Emission => [name, saturate(values[channel])]);
    for (const [written, strength] of [...sources, ...steady]) {
      const name = rename(written);
      this.strengths.set(name, Math.max(strength, this.strengths.get(name) ?? 0));
    }
  }
}
