import { describe, expect, it } from 'vitest';
import type { Creature } from '../../src/plugins/creatures/creature/creature.ts';
import { wrapAngle } from '../../src/plugins/creatures/math/scalar.ts';
import { vec3, yawOf } from '../../src/plugins/creatures/math/vector.ts';
import { Stage } from '../../tools/creatures/stage.ts';

const SEEDS = [1, 2, 3, 4];

function swarm(seed: number, still: boolean, count = 3): [Stage, Creature[]] {
  const stage = new Stage({ hunter: [0, 0, 3], weather: 5, seed, still });
  const rivets = Array.from({ length: count }, (_, i) =>
    stage.spawn('false_rivet', { position: [i * 0.7 - 1, 0, -1] }),
  );
  return [stage, rivets];
}

/** 四十五秒里被钉住几次。 */
function countSnares(seed: number, still: boolean): number {
  const [stage] = swarm(seed, still);
  let before = false;
  let count = 0;
  stage.run(45, () => {
    const { snared } = stage.hunter!;
    if (snared && !before) count++;
    before = snared;
  });
  return count;
}

const total = (counts: readonly number[]): number => counts.reduce((sum, count) => sum + count, 0);

// 每个种子模拟四十五秒，电脑忙时会超过默认的 5 秒。
describe('假铆钉钉鞋', { timeout: 20_000 }, () => {
  it('人站着不动，三颗真的会一起钉住他，又不会一直钉着', () => {
    const counts = SEEDS.map((seed) => countSnares(seed, true));
    expect(total(counts)).toBeGreaterThanOrEqual(SEEDS.length);
    expect(Math.max(...counts)).toBeLessThanOrEqual(5);
  });

  it('人走走停停，也会被钉住', () => {
    expect(total(SEEDS.map((seed) => countSnares(seed, false)))).toBeGreaterThan(0);
  });

  it('扑上去之前围成一圈，间隔大致均匀，前后脚扎下去', () => {
    const [stage, rivets] = swarm(2, true);
    const starts: number[] = [];
    let spread: number[] = [];
    while (starts.length < 3 && stage.time < 60) {
      const ready = rivets.every(({ stateName }) => stateName === 'pin_ready');
      if (ready && spread.length === 0) {
        const angles = rivets
          .map(({ mover }) => yawOf(vec3.sub(mover.position, stage.hunter!.position)))
          .sort((a, b) => a - b);
        spread = angles.map((angle, i) => Math.abs(wrapAngle(angles[(i + 1) % 3] - angle)));
      }
      stage.run(1 / 60, (events) => {
        for (const event of events) {
          if (event.type === 'state' && event.to === 'pin') starts.push(stage.time);
        }
      });
    }
    expect(starts).toHaveLength(3);
    expect(starts[2] - starts[0]).toBeLessThan(0.3);
    expect(Math.min(...spread)).toBeGreaterThan(1.2);
  });
});
