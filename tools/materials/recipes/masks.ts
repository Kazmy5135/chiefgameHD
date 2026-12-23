import { Random } from '../../../src/engine/core/random.ts';
import { drawStroke, Field } from '../field.ts';
import { packMasks, type PackedTexture } from '../packing.ts';
import { smoothstep, TileNoise } from '../tileNoise.ts';

const SIZE = 1024;

/**
 * 通用的脏污噪声，四个通道都拉平过直方图。
 * R 大块斑驳，G 多层云状，B 细斑点，A 碎片状（漆皮、鳞屑的边界）。
 */
export function grunge(): PackedTexture {
  const noise = new TileNoise(11);
  const blotch = Field.paint(SIZE, (u, v) => {
    const [warpU, warpV] = noise.warp(u, v, 0.06, 4);
    return noise.fractal(warpU, warpV, 3, 3, { octaves: 5, gain: 0.42 });
  });
  const cloud = Field.paint(SIZE, (u, v) => noise.fractal(v, u, 9, 9, { octaves: 6, gain: 0.62 }));
  const speckle = Field.paint(SIZE, (u, v) => {
    const { nearest, id } = noise.cells(u, v, 72);
    return smoothstep(0.55, 0.05, nearest) * id + 0.35 * noise.fractal(u, v, 40, 40, { octaves: 3 });
  });
  const chips = Field.paint(SIZE, (u, v) => {
    const [warpU, warpV] = noise.warp(u, v, 0.045, 12);
    const large = noise.cells(warpU, warpV, 13).id;
    const small = noise.cells(warpU, warpV, 41, 41, 7).id;
    return 0.45 * large + 0.2 * small + 0.6 * noise.fractal(u, v, 5, 5, { octaves: 4 });
  });
  return packMasks([blotch.equalized(), cloud.equalized(), speckle.equalized(), chips.equalized()]);
}

/**
 * 顺着重力走的痕迹，+V 是往下。R 宽的水渍，G 细密的流线，两个都拉平过直方图。
 * B 杂乱的划痕，A 顺着 V 的拉丝，这两个是强度，大部分地方是 0。
 */
export function flow(): PackedTexture {
  const noise = new TileNoise(23);
  const random = new Random(23);
  const drips = new Field(SIZE);
  for (let i = 0; i < 150; i++) {
    const strength = random.range(0.35, 1);
    drawStroke(
      drips,
      {
        u: random.next(),
        v: random.next(),
        angle: Math.PI / 2,
        length: random.range(0.15, 0.85),
        radius: random.range(0.002, 0.011),
        strength: (t) => strength * (1 - t) ** 0.7 * smoothstep(0, 0.4, t),
        wander: random.range(0, 0.0015),
      },
      random,
    );
  }
  const wide = Field.paint(SIZE, (u, v) => {
    const drip = drips.at(Math.floor(u * SIZE), Math.floor(v * SIZE));
    return drip + 0.4 * noise.fractal(u, v, 14, 2, { octaves: 4 }) + 0.12 * noise.fractal(u, v, 24, 24);
  });
  const fine = Field.paint(SIZE, (u, v) => noise.fractal(u, v, 70, 3, { octaves: 3, gain: 0.7 }));
  return packMasks([wide.equalized(), fine.equalized(), scratches(random), brushed(noise)]);
}

function scratches(random: Random): Field {
  const field = new Field(SIZE);
  for (let i = 0; i < 420; i++) {
    const strength = random.range(0.2, 1) ** 1.5;
    drawStroke(
      field,
      {
        u: random.next(),
        v: random.next(),
        angle: random.range(0, Math.PI * 2),
        length: random.range(0.01, 0.16) * random.range(0.3, 1),
        radius: 0.0006,
        strength: (t) => strength * Math.sin(Math.PI * t),
        wander: random.range(0, 0.0008),
      },
      random,
    );
  }
  return field;
}

function brushed(noise: TileNoise): Field {
  return Field.paint(SIZE, (u, v) => smoothstep(0.1, 0.7, noise.fractal(u, v, 128, 2, { octaves: 2 })));
}
