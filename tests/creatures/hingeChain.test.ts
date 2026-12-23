import { describe, expect, it } from 'vitest';
import { Random } from '#engine';
import { type Hinge, HingeChain } from '../../src/plugins/creatures/ik/hingeChain.ts';
import { DEGREES } from '../../src/plugins/creatures/math/scalar.ts';

const CHAINS: Readonly<Record<string, { hinges: Hinge[]; tip: number }>> = {
  沸蟹的腿: {
    hinges: [
      { bindAngle: 0.26, length: 0.75, min: -40 * DEGREES, max: 40 * DEGREES },
      { bindAngle: -1.134, length: 0.75, min: 0, max: 110 * DEGREES },
      { bindAngle: -1.46, length: 0.366, min: 0, max: 60 * DEGREES },
    ],
    tip: -85 * DEGREES,
  },
  两节的腿: {
    hinges: [
      { bindAngle: 0.4, length: 0.16, min: -100 * DEGREES, max: 60 * DEGREES },
      { bindAngle: -1.3, length: 0.16, min: 0, max: 120 * DEGREES },
    ],
    tip: -1.3,
  },
  七节的臂: {
    hinges: Array.from({ length: 7 }, (_, i) => ({
      bindAngle: -0.1 * i,
      length: 0.3,
      min: -35 * DEGREES,
      max: 35 * DEGREES,
    })),
    tip: -0.6,
  },
};

/** 在关节范围内随机摆一个姿势，它的末端一定够得着。 */
function reachable(hinges: readonly Hinge[], random: Random): [number, number] {
  let angle = 0;
  let u = 0;
  let v = 0;
  hinges.forEach(({ min, max, length }, i) => {
    const flex = random.range(min, max);
    angle = i === 0 ? flex : angle - flex;
    u += Math.cos(angle) * length;
    v += Math.sin(angle) * length;
  });
  return [u, v];
}

describe.each(Object.entries(CHAINS))('%s', (_, { hinges, tip }) => {
  it('够得着的点都能精确够到，关节不超范围', () => {
    const random = new Random(7);
    let failed = 0;
    for (let i = 0; i < 400; i++) {
      const chain = new HingeChain(hinges, tip);
      const [u, v] = reachable(hinges, random);
      // 真实使用时目标是连续移动的，这里走三十小步过去。
      const [startU, startV] = chain.tip;
      let error = 0;
      for (let step = 1; step <= 30; step++) {
        chain.beginStep();
        error = chain.solve(startU + ((u - startU) * step) / 30, startV + ((v - startV) * step) / 30);
      }
      if (error > 1e-3) failed++;
      chain.flex.forEach((flex, joint) => {
        expect(flex).toBeGreaterThanOrEqual(hinges[joint].min - 1e-9);
        expect(flex).toBeLessThanOrEqual(hinges[joint].max + 1e-9);
      });
    }
    // 直线走过去可能穿过够不着的区域，极少数会卡在关节极限的角落里。
    expect(failed / 400).toBeLessThan(0.02);
  });

  it('够不着的点停在最近处，不发散', () => {
    const chain = new HingeChain(hinges, tip);
    const reach = hinges.reduce((sum, { length }) => sum + length, 0);
    let error = Infinity;
    for (let i = 0; i < 30; i++) {
      chain.beginStep();
      error = chain.solve(reach * 1.5, 0);
    }
    expect(error).toBeGreaterThanOrEqual(reach * 0.5 - 1e-6);
    expect(error).toBeLessThan(reach * 0.62);
  });

  it('目标连续移动时关节也连续', () => {
    const chain = new HingeChain(hinges, tip);
    const [u, v] = chain.tip;
    let previous = Array.from(chain.flex);
    for (let i = 0; i < 300; i++) {
      chain.beginStep();
      const angle = i * 0.05;
      const radius = hinges[0].length * 0.25;
      chain.solve(u + Math.sin(angle) * radius, v + (1 - Math.cos(angle)) * radius);
      const current = Array.from(chain.flex);
      current.forEach((flex, joint) => expect(Math.abs(flex - previous[joint])).toBeLessThan(0.56));
      previous = current;
    }
  });
});
