import { expect, test } from 'vitest';
import type { FrameContext } from '#engine';
import { NEVER_REST, historyLimit, restSchedule } from '../../src/plugins/lighting-gi/historyLimit.ts';

const live = { accumulation: undefined } as FrameContext;

test('切镜头那一帧历史作废，之后上限慢慢放开到顶', () => {
  expect(historyLimit(32, live, 0)).toBe(0);
  const limits = Array.from({ length: 80 }, (_, frame) => historyLimit(32, live, frame + 1));
  expect(limits[0]).toBeLessThan(6);
  expect(limits).toEqual([...limits].sort((a, b) => a - b));
  expect(limits.at(-1)).toBe(32);
});

test('截图累积时一直加长，等于对全部帧求平均', () => {
  expect(historyLimit(64, { accumulation: 200 } as FrameContext, 300)).toBeGreaterThan(200);
});

test('历史放满之前每帧都追，放满才照省法隔帧歇', () => {
  const wanted = [16, 4] as const;
  const live = {} as FrameContext;
  expect(restSchedule(wanted, historyLimit(32, live, 20), 32)).toBe(NEVER_REST);
  expect(restSchedule(wanted, historyLimit(32, live, 200), 32)).toBe(wanted);
});
