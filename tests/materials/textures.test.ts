import { describe, expect, it } from 'vitest';
import { Field } from '../../tools/materials/field.ts';
import { packRelief } from '../../tools/materials/packing.ts';
import { TileNoise } from '../../tools/materials/tileNoise.ts';

const noise = new TileNoise(5);
const POINTS = [0.013, 0.27, 0.5, 0.81, 0.999] as const;

describe('可平铺噪声', () => {
  it('走一个周期回到原值', () => {
    for (const u of POINTS) {
      for (const v of POINTS) {
        expect(noise.fractal(u + 1, v, 6, 3)).toBeCloseTo(noise.fractal(u, v, 6, 3), 6);
        expect(noise.fractal(u, v + 1, 6, 3)).toBeCloseTo(noise.fractal(u, v, 6, 3), 6);
        expect(noise.cells(u + 1, v + 1, 7).nearest).toBeCloseTo(noise.cells(u, v, 7).nearest, 6);
        expect(noise.spots(u + 1, v, 7, 0.4, 1).distance).toBeCloseTo(
          noise.spots(u, v, 7, 0.4, 1).distance,
          6,
        );
      }
    }
  });

  it('没有方向性：横着和竖着的变化一样快', () => {
    const step = 0.004;
    let across = 0;
    let along = 0;
    for (let i = 0; i < 4000; i++) {
      const u = (i * 0.61803) % 1;
      const v = (i * 0.75488) % 1;
      const here = noise.gradient(u, v, 24);
      across += Math.abs(noise.gradient(u + step, v, 24) - here);
      along += Math.abs(noise.gradient(u, v + step, 24) - here);
    }
    expect(across / along).toBeGreaterThan(0.9);
    expect(across / along).toBeLessThan(1.1);
  });
});

it('拉平直方图以后，大于 1 - a 的像素正好占 a', () => {
  const field = Field.paint(128, (u, v) => noise.fractal(u, v, 4) ** 3).equalized();
  for (const share of [0.05, 0.1, 0.5, 0.9]) {
    const covered = field.data.filter((value) => value > 1 - share).length / field.data.length;
    expect(covered).toBeCloseTo(share, 2);
  }
});

describe('起伏贴图', () => {
  const size = 64;

  it('平面的坡度正好是 128，不带偏', () => {
    const { pixels } = packRelief(Field.paint(size, () => 0.5));
    expect([...pixels.slice(0, 2)]).toEqual([128, 128]);
    expect(pixels[3]).toBe(0);
  });

  it('高度沿 U 增大时 R 大于 128，沿 V 不变时 G 不动', () => {
    const { pixels } = packRelief(Field.paint(size, (u) => -Math.cos(u * Math.PI * 2)));
    const quarter = (size / 4) * 4;
    expect(pixels[quarter]).toBeGreaterThan(200);
    expect(pixels[quarter + 1]).toBe(128);
  });

  it('缩小以后，A 里还留着被平均掉的坡度', () => {
    const { pixels } = packRelief(Field.paint(size, (u) => Math.sin(u * Math.PI * 2 * 8)));
    const mean = (channel: number): number => {
      let sum = 0;
      for (let i = channel; i < pixels.length; i += 4) sum += pixels[i]!;
      return sum / (size * size);
    };
    const slope = (mean(0) - 128) / 127;
    const meanSquare = (mean(3) / 255) * 2;
    expect(Math.abs(slope)).toBeLessThan(0.01);
    expect(meanSquare - slope * slope).toBeGreaterThan(0.4);
  });
});
