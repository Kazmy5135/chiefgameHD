import { srgbToLinear } from '../../src/engine/content/values.ts';

/** 8 位 sRGB 图，每像素 3 个数。 */
export interface RgbImage {
  readonly data: Uint8Array;
  readonly width: number;
  readonly height: number;
}

/** 明度 0–100、红绿、黄蓝。 */
export type Lab = [number, number, number];

const SSIM_WINDOW = 8;
/** 取样点周围取平均的半径，像素；避开噪点。 */
const SAMPLE_RADIUS = 4;

/** 线性 RGB → CIELAB（D65）。 */
export function linearToLab(r: number, g: number, b: number): Lab {
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : (t * 24389) / 27 / 116 + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => srgbToLinear(i / 255));

export function toLab({ data }: RgbImage): Float32Array {
  const lab = new Float32Array(data.length);
  for (let i = 0; i < data.length; i += 3)
    lab.set(linearToLab(LINEAR[data[i]], LINEAR[data[i + 1]], LINEAR[data[i + 2]]), i);
  return lab;
}

/** 逐像素色差 ΔE（CIE76）：2 左右刚能看出，10 以上明显不同。 */
export function colorDifference(a: Float32Array, b: Float32Array): Float32Array {
  return Float32Array.from({ length: a.length / 3 }, (_, i) =>
    Math.hypot(a[i * 3] - b[i * 3], a[i * 3 + 1] - b[i * 3 + 1], a[i * 3 + 2] - b[i * 3 + 2]),
  );
}

/** 明度的结构相似度，1 完全一样。不重叠的小窗取平均。 */
export function structuralSimilarity(a: Float32Array, b: Float32Array, width: number): number {
  const height = a.length / 3 / width;
  let [sum, windows] = [0, 0];
  for (let y = 0; y + SSIM_WINDOW <= height; y += SSIM_WINDOW) {
    for (let x = 0; x + SSIM_WINDOW <= width; x += SSIM_WINDOW) {
      sum += windowSimilarity(a, b, width, x, y);
      windows++;
    }
  }
  return sum / windows;
}

function windowSimilarity(a: Float32Array, b: Float32Array, width: number, x0: number, y0: number): number {
  let [sumA, sumB, squareA, squareB, product] = [0, 0, 0, 0, 0];
  for (let y = y0; y < y0 + SSIM_WINDOW; y++) {
    for (let x = x0; x < x0 + SSIM_WINDOW; x++) {
      const [p, q] = [a[(y * width + x) * 3], b[(y * width + x) * 3]];
      sumA += p;
      sumB += q;
      squareA += p * p;
      squareB += q * q;
      product += p * q;
    }
  }
  const count = SSIM_WINDOW ** 2;
  const [meanA, meanB] = [sumA / count, sumB / count];
  const [varianceA, varianceB] = [squareA / count - meanA ** 2, squareB / count - meanB ** 2];
  const covariance = product / count - meanA * meanB;
  // 标准的稳定常数，明度范围 0–100
  const [c1, c2] = [1, 9];
  const luminance = (2 * meanA * meanB + c1) / (meanA ** 2 + meanB ** 2 + c1);
  return (luminance * (2 * covariance + c2)) / (varianceA + varianceB + c2);
}

/** 缩成每格 size 像素的平均 Lab；边上不满一格的不算。 */
export function blockAverages(lab: Float32Array, width: number, size: number): Float32Array {
  const [columns, rows] = [Math.floor(width / size), Math.floor(lab.length / 3 / width / size)];
  const blocks = new Float32Array(columns * rows * 3);
  for (let y = 0; y < rows * size; y++) {
    for (let x = 0; x < columns * size; x++) {
      const block = Math.floor(y / size) * columns + Math.floor(x / size);
      for (let channel = 0; channel < 3; channel++)
        blocks[block * 3 + channel] += lab[(y * width + x) * 3 + channel] / size ** 2;
    }
  }
  return blocks;
}

/** 全图平均的 L、a、b。 */
export function averageLab(lab: Float32Array): Lab {
  const sum: Lab = [0, 0, 0];
  for (let i = 0; i < lab.length; i++) sum[i % 3] += lab[i];
  return sum.map((value) => (value * 3) / lab.length) as Lab;
}

/** 某点附近的平均颜色。uv 从左上角算起。 */
export function sampleLab(lab: Float32Array, width: number, [u, v]: readonly [number, number]): Lab {
  const height = lab.length / 3 / width;
  const [cx, cy] = [Math.round(u * (width - 1)), Math.round(v * (height - 1))];
  const pixels: number[] = [];
  for (let y = Math.max(0, cy - SAMPLE_RADIUS); y <= Math.min(height - 1, cy + SAMPLE_RADIUS); y++)
    for (let x = Math.max(0, cx - SAMPLE_RADIUS); x <= Math.min(width - 1, cx + SAMPLE_RADIUS); x++)
      pixels.push(...lab.subarray((y * width + x) * 3, (y * width + x) * 3 + 3));
  return averageLab(Float32Array.from(pixels));
}

/** 轮廓图：明度变化超过阈值的像素为 1。 */
export function findEdges(lab: Float32Array, width: number, threshold: number): Uint8Array {
  const height = lab.length / 3 / width;
  const edges = new Uint8Array(width * height);
  const lightness = (x: number, y: number): number => lab[(y * width + x) * 3];
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const dx = lightness(x + 1, y) - lightness(x - 1, y);
      const dy = lightness(x, y + 1) - lightness(x, y - 1);
      if (Math.hypot(dx, dy) > threshold) edges[y * width + x] = 1;
    }
  }
  return edges;
}
