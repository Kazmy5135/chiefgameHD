import { describe, expect, it } from 'vitest';
import { shareAfter } from '../../src/plugins/creatures/bridge/bodySystem.ts';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';

const after = (pace: number, waited: number, steps: number): number =>
  shareAfter({ pace, waited } as Creature, steps);

describe('怪隔几步走一次时画到几成', () => {
  it('两步走一次：前一步画前半段，后一步画后半段，中间接得上', () => {
    expect(after(2, 0, 0)).toBe(0);
    expect(after(2, 0, 1)).toBe(after(2, 1, 0));
    expect(after(2, 1, 1)).toBe(1);
  });

  it('下一次还没来就停在走完的样子，不往外推', () => {
    expect(after(2, 3, 0.5)).toBe(1);
  });

  it('走得太稀的不插值', () => {
    expect(after(8, 0, 0)).toBe(1);
  });
});
