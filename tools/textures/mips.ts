/**
 * color   底色、自发光：按 sRGB 存，在线性空间里缩小
 * data    粗糙度、金属度、遮蔽等：原样平均
 * normal  切线空间法线：缩小后重新归一化
 */
export const TEXTURE_KINDS = ['color', 'data', 'normal'] as const;
export type TextureKind = (typeof TEXTURE_KINDS)[number];

export interface Pixels {
  readonly width: number;
  readonly height: number;
  /** RGBA，每分量 0–255，按文件里存的编码。 */
  readonly data: Float32Array;
}

/** 从原图一直缩到 1×1。每一级都由上一级 2×2 平均得到。 */
export function buildMips(source: Pixels, kind: TextureKind): Pixels[] {
  const levels = [source];
  let linear = kind === 'color' ? { ...source, data: mapColor(source.data, toLinear) } : source;
  while (linear.width > 1 || linear.height > 1) {
    linear = halve(linear);
    if (kind === 'normal') renormalize(linear.data);
    levels.push(kind === 'color' ? { ...linear, data: mapColor(linear.data, toSrgb) } : linear);
  }
  return levels;
}

function halve({ width, height, data }: Pixels): Pixels {
  const [w, h] = [Math.max(1, width >> 1), Math.max(1, height >> 1)];
  const result = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const rows = [y * 2, Math.min(y * 2 + 1, height - 1)];
    for (let x = 0; x < w; x++) {
      const columns = [x * 2, Math.min(x * 2 + 1, width - 1)];
      for (let c = 0; c < 4; c++) {
        let sum = 0;
        for (const row of rows) for (const column of columns) sum += data[(row * width + column) * 4 + c];
        result[(y * w + x) * 4 + c] = sum / 4;
      }
    }
  }
  return { width: w, height: h, data: result };
}

function renormalize(data: Float32Array): void {
  for (let i = 0; i < data.length; i += 4) {
    const [x, y, z] = [data[i] / 127.5 - 1, data[i + 1] / 127.5 - 1, data[i + 2] / 127.5 - 1];
    const length = Math.hypot(x, y, z) || 1;
    [x, y, z].forEach((value, c) => (data[i + c] = (value / length + 1) * 127.5));
  }
}

/** 透明度本来就是线性的，不动。 */
function mapColor(data: Float32Array, convert: (value: number) => number): Float32Array {
  return data.map((value, i) => (i % 4 === 3 ? value : convert(value / 255) * 255));
}

function toLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function toSrgb(value: number): number {
  return value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
}
