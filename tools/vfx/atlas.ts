import { BLOCK_BYTES, type CompressedImage } from '../../src/engine/assets/ktx2.ts';

/**
 * 最后一个分量当权重，把权重接近 0 的像素换成周围的加权平均，由粗到细一层层填。
 * 权重本身不变。
 */
export function fillEmpty(pixels: Float32Array, width: number, channels: number): Float32Array {
  const half = width >> 1;
  if (half < 1) return pixels;
  const coarse = fillEmpty(shrink(pixels, width, half), half, channels);
  const result = pixels.slice();
  for (let y = 0; y < width; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * channels;
      const trust = Math.min(pixels[i + channels - 1] * 50, 1);
      if (trust >= 1) continue;
      const j = ((y >> 1) * half + (x >> 1)) * channels;
      for (let c = 0; c < channels - 1; c++)
        result[i + c] = coarse[j + c] + (pixels[i + c] - coarse[j + c]) * trust;
    }
  }
  return result;
}

/** 按权重平均缩小到 target 像素宽；width 是 target 的整数倍。 */
export function shrink(pixels: Float32Array, width: number, target: number): Float32Array {
  const factor = width / target;
  const channels = pixels.length / (width * width);
  const result = new Float32Array(target * target * channels);
  for (let y = 0; y < target; y++) {
    for (let x = 0; x < target; x++) {
      let total = 0;
      const out = (y * target + x) * channels;
      for (let k = 0; k < factor * factor; k++) {
        const source = ((y * factor + Math.floor(k / factor)) * width + x * factor + (k % factor)) * channels;
        const weight = pixels[source + channels - 1] + 1e-6;
        total += weight;
        for (let c = 0; c < channels - 1; c++) result[out + c] += pixels[source + c] * weight;
      }
      for (let c = 0; c < channels - 1; c++) result[out + c] /= total;
      result[out + channels - 1] = total / (factor * factor);
    }
  }
  return result;
}

/** 按格子拼成的整图。各格已经分别压成 BC7，这里只挪动 4×4 的块。 */
export class BlockAtlas {
  private readonly columns: number;
  private readonly cell: number;
  private readonly size: readonly [width: number, height: number];
  private readonly levels: readonly Uint8Array<ArrayBuffer>[];
  private readonly layers: number;

  constructor(columns: number, rows: number, cell: number, layers: number, mips: number) {
    this.columns = columns;
    this.cell = cell;
    this.layers = layers;
    this.size = [columns * cell, rows * cell];
    const pixels = this.size[0] * this.size[1];
    this.levels = Array.from({ length: mips }, (_, mip) => new Uint8Array((pixels >> (mip * 2)) * layers));
  }

  /** mips：这一格从大到小各级的块。 */
  place(index: number, layer: number, mips: readonly Uint8Array[]): void {
    mips.forEach((blocks, mip) => {
      const cellRow = ((this.cell >> mip) / 4) * BLOCK_BYTES;
      const cellRows = (this.cell >> mip) / 4;
      const atlasRow = cellRow * this.columns;
      const layerBytes = (this.size[0] * this.size[1]) >> (mip * 2);
      const top = Math.floor(index / this.columns) * cellRows;
      const start = layer * layerBytes + top * atlasRow + (index % this.columns) * cellRow;
      for (let row = 0; row < cellRows; row++) {
        this.levels[mip].set(blocks.subarray(row * cellRow, (row + 1) * cellRow), start + row * atlasRow);
      }
    });
  }

  toImage(): CompressedImage {
    return {
      format: 'bc7-rgba-unorm',
      width: this.size[0],
      height: this.size[1],
      layers: this.layers,
      levels: this.levels,
    };
  }
}
