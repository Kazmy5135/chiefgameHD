import { describe, expect, test } from 'vitest';
import {
  CASCADES,
  PROBES_PER_CASCADE,
  TOTAL_PROBES,
  cascadeBase,
  cellsOf,
  probeIndex,
  probeSpacing,
} from '../../src/plugins/lighting-gi/probes/probeLayout.ts';
import { ProbeScheduler } from '../../src/plugins/lighting-gi/probes/probeScheduler.ts';

const HOME = [0, 6, 0];
const BUDGET = { steady: 512, cold: 4096 };

/** 跑到没有新探针欠着更新为止。 */
function settled(): ProbeScheduler {
  const scheduler = new ProbeScheduler(BUDGET);
  for (let frame = 0; frame < (TOTAL_PROBES * 4) / BUDGET.cold; frame++) scheduler.plan(HOME);
  return scheduler;
}

test('一层里每个格子的编号互不相同，铺满这一层', () => {
  for (let cascade = 0; cascade < CASCADES; cascade++) {
    const indices = cellsOf(cascadeBase(cascade, [-37.2, 4, 118.9])).map((cell) => probeIndex(cascade, cell));
    expect(new Set(indices).size).toBe(PROBES_PER_CASCADE);
    expect(Math.min(...indices)).toBe(cascade * PROBES_PER_CASCADE);
    expect(Math.max(...indices)).toBe((cascade + 1) * PROBES_PER_CASCADE - 1);
  }
});

describe('探针调度', () => {
  test('刚开始时全部作废，几帧内每个探针都先有一次内容', () => {
    const scheduler = new ProbeScheduler(BUDGET);
    const first = scheduler.plan(HOME);
    expect(first.invalidated).toHaveLength(TOTAL_PROBES);
    expect(first.updates).toHaveLength(BUDGET.cold);
    const seen = new Set(first.updates);
    for (let frame = 1; frame < Math.ceil(TOTAL_PROBES / BUDGET.cold); frame++) {
      for (const index of scheduler.plan(HOME).updates) seen.add(index);
    }
    expect(seen.size).toBe(TOTAL_PROBES);
  });

  test('平时不超预算、同一帧不重复，轮一圈每个探针都轮到', () => {
    const scheduler = settled();
    const seen = new Set<number>();
    const framesPerRound = PROBES_PER_CASCADE / (BUDGET.steady / 8);
    for (let frame = 0; frame < framesPerRound; frame++) {
      const { updates, invalidated } = scheduler.plan(HOME);
      expect(invalidated).toHaveLength(0);
      expect(updates.length).toBeLessThanOrEqual(BUDGET.steady);
      expect(new Set(updates).size).toBe(updates.length);
      for (const index of updates) seen.add(index);
    }
    expect(seen.size).toBe(TOTAL_PROBES);
  });

  test('相机走一格，只有新露出来的那一面作废，并且当帧就更新', () => {
    const scheduler = settled();
    const { invalidated, updates } = scheduler.plan([probeSpacing(0), HOME[1], HOME[2]]);
    const inner = invalidated.filter((index) => index < PROBES_PER_CASCADE);
    expect(inner).toHaveLength(PROBES_PER_CASCADE / 24);
    const updated = new Set(updates);
    expect(invalidated.every((index) => updated.has(index))).toBe(true);
  });

  test('重置后和新建的一模一样，截图才能重现', () => {
    const used = settled();
    for (let frame = 0; frame < 7; frame++) used.plan([frame, 6, 0]);
    used.reset();
    const fresh = new ProbeScheduler(BUDGET);
    for (let frame = 0; frame < 20; frame++) expect(used.plan(HOME)).toEqual(fresh.plan(HOME));
  });
});
