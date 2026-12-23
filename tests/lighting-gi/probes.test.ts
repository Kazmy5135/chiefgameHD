import { describe, expect, test } from 'vitest';
import {
  CASCADES,
  PROBE_COUNTS,
  PROBES_PER_CASCADE,
  TOTAL_PROBES,
  VOLUME_COUNTS,
  VOXEL_SIZE,
  cascadeBase,
  cellsOf,
  probeIndex,
  probeSpacing,
  volumeOrigin,
} from '../../src/plugins/lighting-gi/probes/probeLayout.ts';
import { ProbeScheduler } from '../../src/plugins/lighting-gi/probes/probeScheduler.ts';

const HOME = [0, 6, 0];
/** 沸雨檐城最低的地面。 */
const GROUND = -0.6;
const [STEADY, COLD] = [512, 4096];

/** 跑到没有新探针欠着更新为止。 */
function settled(): ProbeScheduler {
  const scheduler = new ProbeScheduler(COLD);
  for (let frame = 0; frame < (TOTAL_PROBES * 4) / COLD; frame++) scheduler.plan(HOME, GROUND, STEADY);
  return scheduler;
}

test('一层里每个格子的编号互不相同，铺满这一层', () => {
  for (let cascade = 0; cascade < CASCADES; cascade++) {
    const indices = cellsOf(cascadeBase(cascade, [-37.2, 4, 118.9], GROUND)).map((cell) =>
      probeIndex(cascade, cell),
    );
    expect(new Set(indices).size).toBe(PROBES_PER_CASCADE);
    expect(Math.min(...indices)).toBe(cascade * PROBES_PER_CASCADE);
    expect(Math.max(...indices)).toBe((cascade + 1) * PROBES_PER_CASCADE - 1);
  }
});

describe('竖直方向从最低的地面往上铺', () => {
  test('沸雨檐城：贴着水面看，各层和辐照度体都只伸到水面下一格', () => {
    const camera = [0, 1, 0];
    for (let cascade = 0; cascade < CASCADES; cascade++) {
      expect(cascadeBase(cascade, camera, GROUND)[1]).toBe(-1);
    }
    expect(volumeOrigin(camera, GROUND)[1]).toBe(-VOXEL_SIZE);
  });

  test('最低的地面在 -10 米：相机下到谷底，每层都罩住地面和相机', () => {
    const [lowestGround, camera] = [-10, [3, -8, 5]];
    for (let cascade = 0; cascade < CASCADES; cascade++) {
      const spacing = probeSpacing(cascade);
      const bottom = cascadeBase(cascade, camera, lowestGround)[1] * spacing;
      expectCovered(bottom, bottom + (PROBE_COUNTS[1] - 1) * spacing, spacing);
    }
    const bottom = volumeOrigin(camera, lowestGround)[1];
    expectCovered(bottom, bottom + VOLUME_COUNTS[1] * VOXEL_SIZE, VOXEL_SIZE);

    function expectCovered(from: number, to: number, spacing: number): void {
      expect(from).toBeLessThan(lowestGround);
      // 不往地底下浪费格子
      expect(from).toBeGreaterThanOrEqual(lowestGround - spacing);
      expect(to).toBeGreaterThan(camera[1]);
    }
  });
});

describe('探针调度', () => {
  test('刚开始时全部作废，几帧内每个探针都先有一次内容', () => {
    const scheduler = new ProbeScheduler(COLD);
    const first = scheduler.plan(HOME, GROUND, STEADY);
    expect(first.invalidated).toHaveLength(TOTAL_PROBES);
    expect(first.updates).toHaveLength(COLD);
    const seen = new Set(first.updates);
    for (let frame = 1; frame < Math.ceil(TOTAL_PROBES / COLD); frame++) {
      for (const index of scheduler.plan(HOME, GROUND, STEADY).updates) seen.add(index);
    }
    expect(seen.size).toBe(TOTAL_PROBES);
  });

  test('刚开始先补罩住全场的最外层，远处的东西不会黑很久', () => {
    const scheduler = new ProbeScheduler(COLD);
    const outermost = (CASCADES - 1) * PROBES_PER_CASCADE;
    const seen = new Set<number>();
    for (let frame = 0; frame < Math.ceil(PROBES_PER_CASCADE / COLD); frame++) {
      for (const index of scheduler.plan(HOME, GROUND, STEADY).updates) seen.add(index);
    }
    expect([...seen].filter((index) => index >= outermost)).toHaveLength(PROBES_PER_CASCADE);
  });

  test('平时不超预算、同一帧不重复，轮一圈每个探针都轮到', () => {
    const scheduler = settled();
    const seen = new Set<number>();
    const framesPerRound = PROBES_PER_CASCADE / (STEADY / 8);
    for (let frame = 0; frame < framesPerRound; frame++) {
      const { updates, invalidated } = scheduler.plan(HOME, GROUND, STEADY);
      expect(invalidated).toHaveLength(0);
      expect(updates.length).toBeLessThanOrEqual(STEADY);
      expect(new Set(updates).size).toBe(updates.length);
      for (const index of updates) seen.add(index);
    }
    expect(seen.size).toBe(TOTAL_PROBES);
  });

  test('相机走一格，只有新露出来的那一面作废，并且当帧就更新', () => {
    const scheduler = settled();
    const { invalidated, updates } = scheduler.plan([probeSpacing(0), HOME[1], HOME[2]], GROUND, STEADY);
    const inner = invalidated.filter((index) => index < PROBES_PER_CASCADE);
    expect(inner).toHaveLength(PROBES_PER_CASCADE / 24);
    const updated = new Set(updates);
    expect(invalidated.every((index) => updated.has(index))).toBe(true);
  });

  test('重置后和新建的一模一样，截图才能重现', () => {
    const used = settled();
    for (let frame = 0; frame < 7; frame++) used.plan([frame, 6, 0], GROUND, STEADY);
    used.reset();
    const fresh = new ProbeScheduler(COLD);
    for (let frame = 0; frame < 20; frame++)
      expect(used.plan(HOME, GROUND, STEADY)).toEqual(fresh.plan(HOME, GROUND, STEADY));
  });
});
