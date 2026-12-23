import { describe, expect, it } from 'vitest';
import { Random } from '../../../src/engine/core/random.ts';
import { parseKtx2 } from '../../../src/plugins/vfx/textures/ktx2.ts';
import { encodeBc7, paletteOf } from '../../../tools/vfx/bc7.ts';
import { writeKtx2 } from '../../../tools/vfx/ktx2Writer.ts';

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

it('KTX2 写出再读回，内容不变', () => {
  const random = new Random(3);
  const level = (bytes: number): Uint8Array<ArrayBuffer> =>
    Uint8Array.from({ length: bytes }, () => random.range(0, 256));
  const image = { width: 16, height: 8, layers: 2, levels: [level(256), level(64)] };
  const file = writeKtx2(image);
  expect(parseKtx2(file.buffer as ArrayBuffer, 'test')).toEqual(image);
});
