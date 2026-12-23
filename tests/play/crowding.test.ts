import { describe, expect, it } from 'vitest';
import { crowdedBy } from '../../src/play/hunter/crowding.ts';
import type { Foe } from '../../src/play/scene/creatures.ts';

const DT = 1 / 60;
const RADIUS = 0.35;

function foe(tags: string[] = []): Foe {
  const bulk = (): { position: number[]; radius: number }[] => [{ position: [0, 1.5, 0], radius: 1.5 }];
  return { tags, bulk, position: [0, 0, 0], config: { block: 0 } } as unknown as Foe;
}

/** 从 z 处以 speed 往球心走 seconds 秒，返回停在哪和一步最多被推多快。 */
function walk(z: number, speed: number, seconds: number, tags?: string[]): { z: number; fastest: number } {
  let fastest = 0;
  for (let i = 0; i < seconds / DT; i++) {
    z -= speed * DT;
    const walker = { feet: [0, 0, z], radius: RADIUS, velocity: [0, 0, -speed] } as const;
    const push = crowdedBy(foe(tags), walker, DT)?.[1] ?? 0;
    fastest = Math.max(fastest, push / DT);
    z += push;
  }
  return { z, fastest };
}

describe('怪的头和身子挡人', () => {
  it('跑过去走不进它身子里', () => {
    expect(walk(4, 4.8, 3).z).toBeGreaterThan(1.6);
  });

  it('压在底下，慢慢挪到边上，不弹出去', () => {
    const { z, fastest } = walk(0.3, 0, 2);
    expect(z).toBeGreaterThan(1.7);
    expect(fastest).toBeLessThan(1.6);
  });

  it('压在底下也走得出去，它跳起来时不挡', () => {
    expect(walk(0.5, 3, 1.5).z).toBeLessThan(-1.7);
    expect(walk(4, 4.8, 2, ['leaping']).z).toBeLessThan(-5);
  });
});
