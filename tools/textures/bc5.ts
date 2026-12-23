import { BLOCK_BYTES } from '../../src/engine/assets/ktx2.ts';

const CHANNEL_BYTES = 8;

/** BC5 编码：红、绿各自独立地存 8 级，给法线用。pixels 是 RGBA，每分量 0–255，只取前两个分量。 */
export function encodeBc5(pixels: Float32Array, width: number, height: number): Uint8Array {
  const output = new Uint8Array((width * height * BLOCK_BYTES) / 16);
  const values = new Float32Array(16);
  let offset = 0;
  for (let top = 0; top < height; top += 4) {
    for (let left = 0; left < width; left += 4) {
      for (let channel = 0; channel < 2; channel++, offset += CHANNEL_BYTES) {
        for (let i = 0; i < 16; i++)
          values[i] = pixels[((top + (i >> 2)) * width + left + (i & 3)) * 4 + channel];
        writeChannel(output, offset, values);
      }
    }
  }
  return output;
}

function writeChannel(output: Uint8Array, offset: number, values: Float32Array): void {
  const high = Math.round(Math.max(...values));
  const low = Math.round(Math.min(...values));
  output[offset] = high;
  output[offset + 1] = low;
  // 两端相等时全用第 0 级；不等时 high > low，正好选中 8 级插值的模式
  if (high === low) return;
  let position = (offset + 2) * 8;
  for (const value of values) {
    const step = Math.min(Math.max(Math.round(((high - value) / (high - low)) * 7), 0), 7);
    // 第 0、1 号是两端，2–7 号由 high 向 low 排
    const index = step === 0 ? 0 : step === 7 ? 1 : step + 1;
    for (let bit = 0; bit < 3; bit++, position++) {
      if ((index >> bit) & 1) output[position >> 3] |= 1 << (position & 7);
    }
  }
}

/** 第 index 级的值，和显卡解码一致。 */
export function bc5Level(high: number, low: number, index: number): number {
  if (index === 0) return high;
  if (index === 1) return low;
  return ((8 - index) * high + (index - 1) * low) / 7;
}
