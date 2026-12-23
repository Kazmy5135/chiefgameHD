import { describe, expect, it } from 'vitest';
import { buildRadialGrid } from '../../src/plugins/water-rain/water/radialGrid.ts';
import { waterPush } from '../../src/plugins/water-rain/water/waterScene.ts';
import { ringParams } from '../../src/plugins/water-rain/water/wavePatches.ts';

const leg = { radius: 0.2, reach: 0.3, strength: 1 };

describe('推水', () => {
  it('推力顺着走的方向，和帧长成正比', () => {
    const push = waterPush([0.1, 0, 0], [0, 0, 0], leg, 0, 0.1)!;
    expect(push.slice(0, 3)).toEqual([0.1, 0, 0.2]);
    expect(push[4]).toBeGreaterThan(0);
    expect(push[5]).toBeCloseTo(0, 6);
    const half = waterPush([0.05, 0, 0], [0, 0, 0], leg, 0, 0.05)!;
    expect(half[4]).toBeCloseTo(push[4] / 2, 6);
  });

  it('站着不动、离水太高、刚出现、瞬移，都不推水', () => {
    expect(waterPush([0, 0, 0], [0, 0, 0], leg, 0, 0.1)).toBeUndefined();
    expect(waterPush([0.1, 0.5, 0], [0, 0.5, 0], leg, 0, 0.1)).toBeUndefined();
    expect(waterPush([0.1, 0, 0], undefined, leg, 0, 0.1)).toBeUndefined();
    expect(waterPush([30, 0, 0], [0, 0, 0], leg, 0, 0.1)).toBeUndefined();
    expect(waterPush([0.1, 0, 0], [0, 0, 0], leg, 0, 0)).toBeUndefined();
  });

  it('踩下去是往下压，抬起来是往上带', () => {
    expect(waterPush([0, 0, 0], [0, 0.1, 0], leg, 0, 0.1)![6]).toBeGreaterThan(0);
    expect(waterPush([0, 0.1, 0], [0, 0, 0], leg, 0, 0.1)![6]).toBeLessThan(0);
  });
});

describe('雨圈', () => {
  const rings = { density: 170, speed: 0.27, lifetime: 0.62, amplitude: 0.002, wavelength: 0.034 };

  it('一圈波走不出相邻的格子', () => {
    const { cells } = ringParams(rings, 2.4, 0, 1);
    expect(2.4 / cells).toBeGreaterThanOrEqual(rings.speed * rings.lifetime + rings.wavelength);
  });

  it('各层加起来正好是要求的雨量（水面叠两份，各画一半）', () => {
    const { cells, layers, rain } = ringParams(rings, 2.4, 0, 1);
    const dropsPerSecond = (layers * cells ** 2 * rain) / rings.lifetime;
    expect((dropsPerSecond / 2.4 ** 2) * 2).toBeCloseTo(rings.density, 3);
  });
});

describe('水面网格', () => {
  const grid = buildRadialGrid(32, 48, 0.04, 1500);

  it('最外圈落在要求的半径上，最里圈的间距也对', () => {
    const radius = (ring: number): number => (0.04 / grid.growth) * Math.expm1(grid.growth * ring);
    expect(radius(32)).toBeCloseTo(1500, 1);
    expect(radius(1)).toBeLessThan(0.06);
  });

  it('每个顶点都用得上，没有越界', () => {
    expect(Math.max(...grid.indices)).toBe(33 * 48 - 1);
    expect(new Set(grid.indices).size).toBe(33 * 48);
  });
});
