import { describe, expect, it } from 'vitest';
import { FrameBudget, NO_THRIFT, THRIFT_LADDER } from '../src/engine/render/frameBudget.ts';

function run(budget: FrameBudget, seconds: number, interval: number, gpu: number | undefined): void {
  for (let elapsed = 0; elapsed < seconds * 1000; elapsed += interval) budget.observe(interval, gpu);
}

describe('自动降档', () => {
  it('跑得动就用最好的', () => {
    const budget = new FrameBudget();
    run(budget, 60, 16.7, 13);
    expect(budget.thrift).toBe(NO_THRIFT);
  });

  it('偶尔一顿不降', () => {
    const budget = new FrameBudget();
    for (let i = 0; i < 10; i++) {
      run(budget, 5, 16.7, 14);
      budget.observe(300, 14);
    }
    expect(budget.thrift).toBe(NO_THRIFT);
  });

  it('显卡一直赶不上就一级级降到底，不会越界', () => {
    const budget = new FrameBudget();
    run(budget, 4, 25, 24);
    expect(budget.thrift).toBe(THRIFT_LADDER[1]);
    run(budget, 60, 25, 24);
    expect(budget.thrift).toBe(THRIFT_LADDER.at(-1));
  });

  it('显卡刚好擦着边、隔一帧就赶不上一次，也降', () => {
    const budget = new FrameBudget();
    run(budget, 4, 23, 14.5);
    expect(budget.thrift).toBe(THRIFT_LADDER[1]);
  });

  it('是主线程慢就不降，降了也没用', () => {
    const budget = new FrameBudget();
    run(budget, 60, 25, 9);
    expect(budget.thrift).toBe(NO_THRIFT);
    // 主线程很慢时显卡降了频，画得久，但大半时间闲着
    run(budget, 60, 100, 40);
    expect(budget.thrift).toBe(NO_THRIFT);
  });

  it('宽裕了会还回来', () => {
    const budget = new FrameBudget();
    run(budget, 60, 25, 24);
    run(budget, 120, 16.7, 6);
    expect(budget.thrift).toBe(NO_THRIFT);
  });

  it('升上去又撑不住，来回切的次数越来越少', () => {
    const budget = new FrameBudget();
    let switches = 0;
    let known = budget.thrift;
    for (let i = 0; i < 300 * 60; i++) {
      const isBest = budget.thrift === NO_THRIFT;
      budget.observe(isBest ? 20 : 16.7, isBest ? 19 : 10);
      if (budget.thrift !== known) switches++;
      known = budget.thrift;
    }
    expect(switches).toBeLessThan(12);
  });

  it('一级比一级省', () => {
    for (let i = 1; i < THRIFT_LADDER.length; i++) {
      const [better, cheaper] = [THRIFT_LADDER[i - 1], THRIFT_LADDER[i]];
      expect(cheaper.renderScale).toBeLessThanOrEqual(better.renderScale);
      expect(cheaper.economy).toBeGreaterThanOrEqual(better.economy);
    }
  });
});
