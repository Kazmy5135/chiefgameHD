import { describe, expect, it } from 'vitest';
import {
  affordable,
  hunterImpact,
  plungeSpeed,
  type WaterImpact,
} from '../../src/plugins/water-rain/water/splashSystem.ts';

describe('扎进水里', () => {
  it('从水面上快速扎下去才溅，水位涨了照涨了的算', () => {
    expect(plungeSpeed(0.1, -0.1, 0, 0.05)).toBeCloseTo(4);
    expect(plungeSpeed(0.2, 0.1, 0, 0.05)).toBe(0);
    expect(plungeSpeed(0.2, 0.1, 0.15, 0.05)).toBeCloseTo(2);
  });

  it('慢慢放下去、本来就在水里、刚出现、瞬移，都不溅', () => {
    expect(plungeSpeed(0.01, -0.01, 0, 0.05)).toBe(0);
    expect(plungeSpeed(-0.1, -0.5, 0, 0.05)).toBe(0);
    expect(plungeSpeed(undefined, -0.5, 0, 0.05)).toBe(0);
    expect(plungeSpeed(10, -10, 0, 0.05)).toBe(0);
  });
});

describe('水花的份额', () => {
  const impact = (effort: number): WaterImpact => ({ position: [0, 0, 0], effort, amount: 1 });

  it('不够分时先给力气大的，塞不下的不溅', () => {
    expect(
      affordable([impact(0.3), impact(5), impact(1), impact(4)], 1.5).map(({ effort }) => effort),
    ).toEqual([5, 4, 0.3]);
    expect(affordable([impact(5)], 0)).toEqual([]);
  });
});

describe('人溅起来的水', () => {
  const position = [3, -0.1, 5] as const;
  const step = { type: 'footstep', position, isRunning: false, isLaden: false } as const;

  it('踩在水里的脚步才溅，跑起来更多，落在水面上', () => {
    const walked = hunterImpact({ ...step, surface: 'water' }, true, 0.15)!;
    expect(walked.position).toEqual([3, 0.15, 5]);
    expect(hunterImpact({ ...step, surface: 'water', isRunning: true }, true, 0)!.amount).toBeGreaterThan(
      walked.amount,
    );
    expect(hunterImpact({ ...step, surface: 'wood' }, false, 0)).toBeUndefined();
  });

  it('掉进深水比蹚水翻滚溅得大，干地上翻滚不溅', () => {
    const roll = { type: 'action', name: 'roll', variant: 0, position } as const;
    const fall = hunterImpact({ type: 'fell_in', position }, false, 0)!;
    expect(fall.effort).toBeGreaterThan(hunterImpact(roll, true, 0)!.effort);
    expect(hunterImpact(roll, false, 0)).toBeUndefined();
  });
});
