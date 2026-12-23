import { type Vec3, vec3 } from '../math/vector.ts';
import type { Loop } from './loop.ts';

export interface SlotPose {
  readonly position: Readonly<Vec3>;
  readonly up: Readonly<Vec3>;
  readonly forward: Readonly<Vec3>;
  /** 待在上面能来回挪：从 position 往两头各挪这么多，横梁和拱肚用。 */
  readonly rail?: Readonly<Vec3>;
  /** 长条的怪不是待在一点上，是绕着这一圈盘着。 */
  readonly loop?: Loop;
}

/**
 * 一个能待的位置：墙上的钉眼、棚顶的钉位、蟹壳底下的空当。
 * 场景和怪物都能提供，占用的一方不用知道对方是谁——怪物之间的配合全走这里。
 */
export interface Slot {
  readonly kind: string;
  /** 由哪只怪提供；场景提供的没有。 */
  readonly host?: number;
  /** 趴在上面，不是吊在下面；只对会吊着的怪有区别。 */
  readonly perch?: boolean;
  /** 现在能不能进。 */
  readonly open: () => boolean;
  readonly read: () => SlotPose;
}

export class SlotBoard {
  private readonly slots = new Set<Slot>();
  private readonly occupants = new Map<Slot, number>();

  add(slot: Slot): void {
    this.slots.add(slot);
  }

  /** 怪物消失时撤掉它提供的位置，并让出它占着的。 */
  forget(creature: number): void {
    this.release(creature);
    for (const slot of [...this.slots].filter(({ host }) => host === creature)) this.remove(slot);
  }

  remove(slot: Slot): void {
    this.slots.delete(slot);
    this.occupants.delete(slot);
  }

  has(slot: Slot): boolean {
    return this.slots.has(slot);
  }

  nearest(kind: string, position: Readonly<Vec3>, within: number, creature: number): Slot | undefined {
    let best: Slot | undefined;
    let bestDistance = within;
    for (const slot of this.slots) {
      if (slot.kind !== kind || slot.host === creature || !slot.open()) continue;
      const occupant = this.occupants.get(slot);
      if (occupant !== undefined && occupant !== creature) continue;
      const distance = vec3.distance(slot.read().position as Vec3, position as Vec3);
      if (distance >= bestDistance) continue;
      best = slot;
      bestDistance = distance;
    }
    return best;
  }

  /** 占住一个位置，同时让出原来的。 */
  claim(slot: Slot, creature: number): void {
    this.release(creature);
    this.occupants.set(slot, creature);
  }

  release(creature: number): void {
    for (const [slot, occupant] of this.occupants) if (occupant === creature) this.occupants.delete(slot);
  }

  occupantsOf(host: number): number[] {
    return [...this.occupants].flatMap(([slot, occupant]) => (slot.host === host ? [occupant] : []));
  }
}
