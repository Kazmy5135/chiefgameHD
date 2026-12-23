import { describe, expect, it } from 'vitest';
import { FIXED_STEP } from '#engine';
import { Mover } from '../../src/plugins/creatures/creature/mover.ts';

const CONFIG = { acceleration: 5, braking: 5, turnRate: 90, turnAcceleration: 180, headFirst: false };
const STILL = { forward: 0, side: 0, steer: 0, track: 0 };
const HEIGHT = 1.4;

describe('上下台阶时身子跟着升降', () => {
  /** 站到一块高 HEIGHT 的台面上，隔 stretch 个固定步走一次，记下每次的高度。 */
  const climb = (stretch: number, seconds: number): number[] => {
    const mover = new Mover(CONFIG);
    const ground = {
      project: ([x, , z]: readonly number[]) => ({ position: [x, HEIGHT, z], normal: [0, 1, 0] }),
    };
    const dt = FIXED_STEP * stretch;
    return Array.from({ length: Math.round(seconds / dt) }, () => {
      mover.update({ velocity: [0, 0, 0] }, STILL, { ground } as never, dt);
      return mover.position[1];
    });
  };

  it.each([1, 2, 4, 8])('一次顶 %i 步也稳稳升上去，不过头', (stretch) => {
    const heights = climb(stretch, 20);
    expect(Math.max(...heights)).toBeLessThanOrEqual(HEIGHT + 1e-6);
    expect(heights.at(-1)).toBeCloseTo(HEIGHT, 4);
  });

  it('走得稀和走得密，同一时刻差不多高', () => {
    expect(climb(8, 0.4).at(-1)).toBeCloseTo(climb(1, 0.4).at(-1)!, 5);
  });
});
