import { BLOCK_BYTES } from '../../src/engine/assets/ktx2.ts';

/**
 * BC7 编码，只用模式 6：一块 4×4 像素共用一对 RGBA 端点，16 级插值。
 * 写实的底色、粗糙度、烟的受光都够准（底色约 50 分贝）；四个通道互不相关的遮罩只有 30 出头，留 PNG 更好。
 */
const WEIGHTS = [0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64];
const POWER_ITERATIONS = 4;
const REFINEMENTS = 2;

type Color = [number, number, number, number];

interface Endpoints {
  /** 每个分量 7 位。 */
  readonly low: Color;
  readonly high: Color;
  /** 四个分量共用的最低位。 */
  readonly lowBit: number;
  readonly highBit: number;
}

interface Candidate extends Endpoints {
  readonly indices: Uint8Array;
  readonly error: number;
}

/** pixels 是 RGBA，每分量 0–255；宽高都是 4 的倍数。块按行存。 */
export function encodeBc7(pixels: Float32Array, width: number, height: number): Uint8Array {
  const output = new Uint8Array((width * height * BLOCK_BYTES) / 16);
  const block = new Float32Array(64);
  let offset = 0;
  for (let top = 0; top < height; top += 4) {
    for (let left = 0; left < width; left += 4) {
      for (let y = 0; y < 4; y++) {
        const start = ((top + y) * width + left) * 4;
        block.set(pixels.subarray(start, start + 16), y * 16);
      }
      writeBlock(output, offset, encodeBlock(block));
      offset += BLOCK_BYTES;
    }
  }
  return output;
}

function encodeBlock(block: Float32Array): Candidate {
  let [low, high] = principalSpan(block);
  let best = quantize(block, low, high);
  for (let i = 0; i < REFINEMENTS && best.error > 0; i++) {
    const fitted = fitEndpoints(block, best.indices);
    if (!fitted) break;
    [low, high] = fitted;
    const candidate = quantize(block, low, high);
    if (candidate.error >= best.error) break;
    best = candidate;
  }
  return best;
}

/** 颜色分布最长的那个方向上的两端。 */
function principalSpan(block: Float32Array): [Color, Color] {
  const mean: Color = [0, 0, 0, 0];
  for (let i = 0; i < 64; i++) mean[i & 3] += block[i] / 16;
  let axis: Color = [1, 1, 1, 1];
  for (let k = 0; k < POWER_ITERATIONS; k++) {
    const next: Color = [0, 0, 0, 0];
    for (let p = 0; p < 64; p += 4) {
      const t = project(block, p, mean, axis);
      for (let c = 0; c < 4; c++) next[c] += (block[p + c] - mean[c]) * t;
    }
    const length = Math.sqrt(next.reduce((sum, value) => sum + value * value, 0));
    if (length < 1e-6) return [mean, mean];
    axis = next.map((value) => value / length) as Color;
  }
  let [near, far] = [Infinity, -Infinity];
  for (let p = 0; p < 64; p += 4) {
    const t = project(block, p, mean, axis);
    near = Math.min(near, t);
    far = Math.max(far, t);
  }
  const at = (t: number): Color => mean.map((value, c) => value + axis[c] * t) as Color;
  return [at(near), at(far)];
}

function project(block: Float32Array, pixel: number, mean: Color, axis: Color): number {
  let sum = 0;
  for (let c = 0; c < 4; c++) sum += (block[pixel + c] - mean[c]) * axis[c];
  return sum;
}

/** 已知每个像素用第几级，反过来用最小二乘求最合适的两端。 */
function fitEndpoints(block: Float32Array, indices: Uint8Array): [Color, Color] | undefined {
  let [aa, ab, bb] = [0, 0, 0];
  const a: Color = [0, 0, 0, 0];
  const b: Color = [0, 0, 0, 0];
  for (let i = 0; i < 16; i++) {
    const t = WEIGHTS[indices[i]] / 64;
    aa += (1 - t) * (1 - t);
    ab += (1 - t) * t;
    bb += t * t;
    for (let c = 0; c < 4; c++) {
      a[c] += (1 - t) * block[i * 4 + c];
      b[c] += t * block[i * 4 + c];
    }
  }
  const determinant = aa * bb - ab * ab;
  if (Math.abs(determinant) < 1e-6) return undefined;
  const low = a.map((value, c) => (value * bb - b[c] * ab) / determinant) as Color;
  const high = b.map((value, c) => (value * aa - a[c] * ab) / determinant) as Color;
  return [low, high];
}

/** 端点取整。共用的最低位有四种组合，都试一遍。 */
function quantize(block: Float32Array, low: Color, high: Color): Candidate {
  let best: Candidate | undefined;
  for (let bits = 0; bits < 4; bits++) {
    const [lowBit, highBit] = [bits & 1, bits >> 1];
    const round = (color: Color, bit: number): Color =>
      color.map((value) => Math.min(Math.max(Math.round((value - bit) / 2), 0), 127)) as Color;
    const endpoints = { low: round(low, lowBit), high: round(high, highBit), lowBit, highBit };
    const candidate = chooseIndices(block, endpoints);
    if (!best || candidate.error < best.error) best = candidate;
  }
  return best!;
}

function chooseIndices(block: Float32Array, endpoints: Endpoints): Candidate {
  const palette = paletteOf(endpoints);
  const indices = new Uint8Array(16);
  let error = 0;
  for (let i = 0; i < 16; i++) {
    let nearest = Infinity;
    for (let level = 0; level < 16; level++) {
      let distance = 0;
      for (let c = 0; c < 4; c++) distance += (block[i * 4 + c] - palette[level * 4 + c]) ** 2;
      if (distance < nearest) {
        nearest = distance;
        indices[i] = level;
      }
    }
    error += nearest;
  }
  return { ...endpoints, indices, error };
}

/** 16 级颜色，和显卡解码的算法逐位一致。 */
export function paletteOf({ low, high, lowBit, highBit }: Endpoints): Uint8Array {
  const palette = new Uint8Array(64);
  for (let level = 0; level < 16; level++) {
    const weight = WEIGHTS[level];
    for (let c = 0; c < 4; c++) {
      const a = low[c] * 2 + lowBit;
      const b = high[c] * 2 + highBit;
      palette[level * 4 + c] = ((64 - weight) * a + weight * b + 32) >> 6;
    }
  }
  return palette;
}

function writeBlock(output: Uint8Array, offset: number, candidate: Candidate): void {
  let { low, high, lowBit, highBit } = candidate;
  let flip = 0;
  // 第一个像素的级数只存 3 位，最高位必须是 0；不是就把两端对调
  if (candidate.indices[0] > 7) {
    [low, high, lowBit, highBit] = [high, low, highBit, lowBit];
    flip = 15;
  }
  let position = offset * 8;
  const write = (value: number, bits: number): void => {
    for (let i = 0; i < bits; i++, position++) {
      if ((value >> i) & 1) output[position >> 3] |= 1 << (position & 7);
    }
  };
  write(1 << 6, 7);
  for (let c = 0; c < 4; c++) {
    write(low[c], 7);
    write(high[c], 7);
  }
  write(lowBit, 1);
  write(highBit, 1);
  candidate.indices.forEach((index, i) => write(index ^ flip, i === 0 ? 3 : 4));
}
