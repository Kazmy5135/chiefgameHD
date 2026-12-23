import { describe, expect, it } from 'vitest';
import { placeWakeWindow, wakeSteps } from '../../src/plugins/water-rain/water/wakeWindow.ts';

const SIZE = 64;
const CELL = 0.1;

describe('推水模拟窗口', () => {
  it('相机在一格之内移动时窗口不动，跨格才挪一格', () => {
    const at = (x: number): readonly [number, number] =>
      placeWakeWindow([x, 2, 0], [0, 0], SIZE, CELL).origin;
    expect(at(1.01)).toEqual(at(1.09));
    expect(at(1.11)[0] - at(1.09)[0]).toBe(1);
  });

  it('窗口罩得住相机脚下，并偏向前方', () => {
    const { origin } = placeWakeWindow([0, 2, 0], [0, -1], SIZE, CELL);
    expect(origin[1]).toBeLessThan(-SIZE / 2);
    expect(origin[1] + SIZE).toBeGreaterThan(0);
  });

  it('任何帧长下每小步都稳定', () => {
    for (const dt of [0, 1 / 240, 1 / 60, 1 / 30, 0.5]) {
      const steps = wakeSteps(dt, 1.3, 0.05);
      expect((1.3 * steps.dt) / 0.05).toBeLessThan(0.866);
      expect(steps.count).toBeGreaterThanOrEqual(1);
    }
    const normal = wakeSteps(1 / 60, 1.3, 0.05);
    expect(normal.count * normal.dt).toBeCloseTo(1 / 60, 8);
  });
});

/** 与 wake_step.wgsl 相同的更新，用来确认稳定上限不是拍脑袋的。 */
describe('九点波动方程', () => {
  const energyAfter = (courant: number): number => {
    const n = 32;
    let height = Float64Array.from({ length: n * n }, (_, i) =>
      ((i % n) + Math.floor(i / n)) % 2 ? 1e-3 : -1e-3,
    );
    height[n * 16 + 16] += 0.05;
    const velocity = new Float64Array(n * n);
    for (let step = 0; step < 400; step++) {
      const next = new Float64Array(n * n);
      for (let z = 0; z < n; z++) {
        for (let x = 0; x < n; x++) {
          const h = (dx: number, dz: number): number => height[((z + dz + n) % n) * n + ((x + dx + n) % n)];
          const edges = h(1, 0) + h(-1, 0) + h(0, 1) + h(0, -1);
          const corners = h(1, 1) + h(-1, 1) + h(1, -1) + h(-1, -1);
          velocity[z * n + x] += (courant ** 2 * (4 * edges + corners - 20 * h(0, 0))) / 6;
          next[z * n + x] = h(0, 0) + velocity[z * n + x];
        }
      }
      height = next;
    }
    return height.reduce((sum, h) => sum + h * h, 0);
  };

  it('0.6 稳定，0.9 会炸', () => {
    expect(energyAfter(0.6)).toBeLessThan(0.1);
    expect(energyAfter(0.9)).toBeGreaterThan(1e6);
  });
});
