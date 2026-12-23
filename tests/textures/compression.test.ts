import { describe, expect, it } from 'vitest';
import { Random } from '../../src/engine/core/random.ts';
import { parseKtx2, type CompressedImage } from '../../src/engine/assets/ktx2.ts';
import { textureBytes } from '../../src/engine/render/materials/textureUsage.ts';
import { bc5Level, encodeBc5 } from '../../tools/textures/bc5.ts';
import { encodeBc7, paletteOf } from '../../tools/textures/bc7.ts';
import { buildMips, type Pixels } from '../../tools/textures/mips.ts';
import { writeKtx2 } from '../../tools/textures/ktx2Writer.ts';

type Color = [number, number, number, number];

/** 按规范解一块模式 6，返回 16 个 RGBA。 */
function decodeBlock(block: Uint8Array): number[] {
  let position = 0;
  const read = (bits: number): number => {
    let value = 0;
    for (let i = 0; i < bits; i++, position++) value |= ((block[position >> 3] >> (position & 7)) & 1) << i;
    return value;
  };
  expect(read(7)).toBe(64);
  const pairs = Array.from({ length: 4 }, () => [read(7), read(7)]);
  const [lowBit, highBit] = [read(1), read(1)];
  const palette = paletteOf({
    low: pairs.map(([low]) => low) as Color,
    high: pairs.map(([, high]) => high) as Color,
    lowBit,
    highBit,
  });
  return Array.from({ length: 16 }, (_, i) => read(i === 0 ? 3 : 4)).flatMap((index) => [
    ...palette.subarray(index * 4, index * 4 + 4),
  ]);
}

function worstError(pixels: number[]): number {
  const decoded = decodeBlock(encodeBc7(new Float32Array(pixels), 4, 4));
  return Math.max(...decoded.map((value, i) => Math.abs(value - pixels[i])));
}

describe('BC7', () => {
  it('单色基本无损', () => {
    for (const color of [
      [0, 0, 0, 0],
      [255, 255, 255, 255],
      [12, 90, 200, 33],
    ]) {
      // prettier-ignore
      expect(worstError(Array.from({ length: 16 }, () => color).flat())).toBeLessThanOrEqual(1);
    }
  });

  it('平缓的渐变误差很小，方向正反都对', () => {
    const ramp = (t: number): number[] => [40 + 90 * t, 200 - 60 * t, 128, 255 * t];
    const pixels = Array.from({ length: 16 }, (_, i) => ramp(i / 15));
    expect(worstError(pixels.flat())).toBeLessThanOrEqual(9);
    expect(worstError(pixels.toReversed().flat())).toBeLessThanOrEqual(9);
  });
});

it('KTX2 写出再读回，内容不变', async () => {
  const random = new Random(3);
  const level = (bytes: number): Uint8Array<ArrayBuffer> =>
    Uint8Array.from({ length: bytes }, () => random.range(0, 256));
  const image: CompressedImage = {
    format: 'bc5-rg-unorm',
    width: 16,
    height: 8,
    layers: 2,
    levels: [level(256), level(64)],
  };
  const file = writeKtx2(image);
  expect(await parseKtx2(file.buffer as ArrayBuffer, 'test')).toEqual(image);
});

it('KTX2 每级解压后的长度对不上就报错', async () => {
  const image: CompressedImage = {
    format: 'bc7-rgba-unorm',
    width: 8,
    height: 8,
    layers: 1,
    levels: [new Uint8Array(64)],
  };
  const file = writeKtx2(image);
  new DataView(file.buffer).setBigUint64(80 + 16, 128n, true);
  await expect(parseKtx2(file.buffer as ArrayBuffer, 'test')).rejects.toThrow('可能不完整');
});

it('BC5 两个分量各自独立，误差不超过半级', () => {
  const pixels = new Float32Array(64);
  for (let i = 0; i < 16; i++) pixels.set([40 + i * 11, 250 - ((i * 7) % 16) * 9, 0, 0], i * 4);
  const block = encodeBc5(pixels, 4, 4);
  for (let channel = 0; channel < 2; channel++) {
    const bytes = block.subarray(channel * 8, channel * 8 + 8);
    const bits = bytes.subarray(2).reduce((sum, byte, i) => sum | (BigInt(byte) << BigInt(i * 8)), 0n);
    for (let i = 0; i < 16; i++) {
      const index = Number((bits >> BigInt(i * 3)) & 7n);
      const halfStep = (bytes[0] - bytes[1]) / 14;
      const error = Math.abs(bc5Level(bytes[0], bytes[1], index) - pixels[i * 4 + channel]);
      expect(error).toBeLessThanOrEqual(halfStep + 0.5);
    }
  }
});

describe('mip', () => {
  const checker = (a: number[], b: number[]): Pixels => ({
    width: 2,
    height: 2,
    data: new Float32Array([...a, ...b, ...b, ...a]),
  });

  it('颜色在线性空间里平均：黑白各半是 188，不是 128', () => {
    const [, mip] = buildMips(checker([0, 0, 0, 255], [255, 255, 255, 255]), 'color');
    expect(mip.data[0]).toBeCloseTo(187.5, 0);
    expect(mip.data[3]).toBe(255);
  });

  it('法线平均后仍是单位长', () => {
    const [, mip] = buildMips(checker([218, 128, 218, 255], [37, 128, 218, 255]), 'normal');
    const length = Math.hypot(...[0, 1, 2].map((c) => mip.data[c] / 127.5 - 1));
    expect(length).toBeCloseTo(1);
  });
});

it('显存按格式和 mip 算：压缩的是四分之一', () => {
  const shape = { width: 1024, height: 1024, depthOrArrayLayers: 1, mipLevelCount: 11 };
  const [raw, compressed] = [
    textureBytes({ ...shape, format: 'rgba8unorm' }),
    textureBytes({ ...shape, format: 'bc7-rgba-unorm' }),
  ];
  expect(raw / 1024 / 1024).toBeCloseTo(5.33, 1);
  expect(raw / compressed).toBeCloseTo(4, 2);
});
