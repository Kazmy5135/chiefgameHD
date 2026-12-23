import type { Moment, Reaction } from './reaction.ts';

/** 割一刀溅一下，割断了断面喷一阵再往下滴。 */
export class Butchery implements Reaction {
  update({ events, nozzles }: Moment): void {
    for (const event of events) {
      if (event.type !== 'cut') continue;
      if (event.isDone) nozzles.burst('limb_cut', { position: event.position });
      else nozzles.burst('hit_flesh', { position: event.position, scale: 0.6 });
    }
  }
}
