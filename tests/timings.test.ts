import { expect, test } from 'vitest';
import type { GpuTimings } from '../src/app/automation.ts';
import { byModule, isDisturbed, medianTimings } from '../tools/lib/timings.ts';

test('几轮取中位数，偶尔一轮特别慢不影响结果', () => {
  const rounds = [
    { frame: 10, passes: { 'gi.gather': 2, 'water.mirror': 1 } },
    { frame: 30, passes: { 'gi.gather': 9, 'water.mirror': 1.2 } },
    { frame: 11, passes: { 'gi.gather': 2.2, 'water.mirror': 1.1 } },
  ];
  expect(medianTimings(rounds)).toEqual({ frame: 11, passes: { 'gi.gather': 2.2, 'water.mirror': 1.1 } });
});

test('有的轮次没有这个 pass，按没花时间算', () => {
  const rounds: GpuTimings[] = [
    { frame: 10, passes: { 'rain.drips': 4 } },
    { frame: 10, passes: {} },
  ];
  expect(medianTimings(rounds).passes).toEqual({ 'rain.drips': 2 });
});

test('按模块加起来，从大到小', () => {
  expect(byModule({ 'gi.gather': 1, 'engine.gbuffer': 3, 'gi.volume': 1.5 })).toEqual([
    ['engine', 3],
    ['gi', 2.5],
  ]);
});

test('显卡降频，或者别的程序占得多，这一轮不算', () => {
  const quiet = { clock: 1755, rival: { name: 'AweSun', percent: 3 } };
  expect(isDisturbed(quiet)).toBe(false);
  expect(isDisturbed({ ...quiet, clock: 900 })).toBe(true);
  expect(isDisturbed({ ...quiet, rival: { name: 'game', percent: 40 } })).toBe(true);
});
