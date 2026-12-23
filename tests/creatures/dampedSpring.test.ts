import { describe, expect, it } from 'vitest';
import { FIXED_STEP } from '#engine';
import { springTo } from '../../src/plugins/creatures/dynamics/dampedSpring.ts';

describe('解出来的弹簧', () => {
  const run = (
    frequency: number,
    damping: number,
    dt: number,
    seconds: number,
  ): { value: number; velocity: number } => {
    let state = { value: 0, velocity: 3 };
    for (let i = 0; i < Math.round(seconds / dt); i++) state = springTo(1, state, { frequency, damping }, dt);
    return state;
  };

  it.each([0.2, 1, 2.5])('阻尼 %f：一次走八步和走八次一样', (damping) => {
    const [sparse, dense] = [run(2.6, damping, 8 * FIXED_STEP, 0.4), run(2.6, damping, FIXED_STEP, 0.4)];
    expect(sparse.value).toBeCloseTo(dense.value, 9);
    expect(sparse.velocity).toBeCloseTo(dense.velocity, 9);
  });

  it('和切得很细一小步一小步累加的对得上', () => {
    const [omega, damping, tiny] = [2 * Math.PI * 2.6, 0.3, 1e-6];
    let [value, velocity] = [0, 3];
    for (let i = 0; i < 0.2 / tiny; i++) {
      velocity += ((1 - value) * omega ** 2 - 2 * damping * omega * velocity) * tiny;
      value += velocity * tiny;
    }
    expect(run(2.6, damping, 0.1, 0.2).value).toBeCloseTo(value, 4);
  });

  it('频率再高、步子再大也停得下来', () => {
    expect(run(30, 0.1, 0.25, 20).value).toBeCloseTo(1, 6);
  });
});
