import sharp from 'sharp';
import type { CompressedFormat, CompressedImage } from '../../src/engine/assets/ktx2.ts';
import { WorkerPool } from '../lib/workerPool.ts';
import type { EncodeJob } from './encodeWorker.ts';
import { buildMips, type Pixels, type TextureKind } from './mips.ts';

/** 机器上还有别的活在跑，少占几个核。 */
const WORKERS = 4;
const STRIP_HEIGHT = 128;
const FORMATS: Readonly<Record<TextureKind, CompressedFormat>> = {
  color: 'bc7-rgba-unorm-srgb',
  data: 'bc7-rgba-unorm',
  normal: 'bc5-rg-unorm',
};

/** 图片 → 带全部 mip 的 BC 压缩贴图。用完要 close。 */
export class TextureCompressor {
  private readonly pool = new WorkerPool<EncodeJob, Uint8Array<ArrayBuffer>>(
    new URL('./encodeWorker.ts', import.meta.url),
    WORKERS,
  );

  async compress(image: Uint8Array, kind: TextureKind, maxSize: number): Promise<CompressedImage> {
    const source = await readPixels(image, maxSize);
    const mips = buildMips(source, kind);
    const levels = mips.map(({ width, height }) => new Uint8Array(blocks(width) * blocks(height) * 16));
    for (const [i, mip] of mips.entries()) await this.encode(padToBlocks(mip), kind, levels[i]);
    await this.pool.settle();
    return { format: FORMATS[kind], width: source.width, height: source.height, layers: 1, levels };
  }

  close(): Promise<void> {
    return this.pool.close();
  }

  private async encode(
    { width, height, data }: Pixels,
    kind: TextureKind,
    output: Uint8Array,
  ): Promise<void> {
    for (let top = 0; top < height; top += STRIP_HEIGHT) {
      const rows = Math.min(STRIP_HEIGHT, height - top);
      const pixels = data.slice(top * width * 4, (top + rows) * width * 4);
      const job = { pixels, width, height: rows, isNormal: kind === 'normal' };
      // 每像素正好一个字节
      await this.pool.submit(job, (encoded) => output.set(encoded, top * width));
    }
  }
}

function blocks(length: number): number {
  return Math.ceil(length / 4);
}

/** 宽高取到 4 的倍数，不超过 maxSize。 */
async function readPixels(image: Uint8Array, maxSize: number): Promise<Pixels> {
  const { width, height } = await sharp(image).metadata();
  const scale = Math.min(1, maxSize / Math.max(width, height));
  const fit = (length: number): number => Math.max(4, Math.round((length * scale) / 4) * 4);
  const [w, h] = [fit(width), fit(height)];
  const input = sharp(image).ensureAlpha();
  const resized = w === width && h === height ? input : input.resize(w, h, { fit: 'fill' });
  return { width: w, height: h, data: Float32Array.from(await resized.raw().toBuffer()) };
}

/** 小于 4 像素的 mip 用边上的像素补满一块。 */
function padToBlocks({ width, height, data }: Pixels): Pixels {
  const [w, h] = [blocks(width) * 4, blocks(height) * 4];
  if (w === width && h === height) return { width, height, data };
  const padded = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = (Math.min(y, height - 1) * width + Math.min(x, width - 1)) * 4;
      padded.set(data.subarray(from, from + 4), (y * w + x) * 4);
    }
  }
  return { width: w, height: h, data: padded };
}
