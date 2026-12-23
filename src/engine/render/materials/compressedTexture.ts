import { BLOCK_BYTES, type CompressedImage } from '../../assets/ktx2.ts';

export interface NamedImage {
  readonly name: string;
  readonly image: CompressedImage;
}

/** 各张图的层首尾相接，放进一个贴图。比 maxSize 大的那几级 mip 不上传。 */
export function uploadCompressed(
  device: GPUDevice,
  images: readonly NamedImage[],
  maxSize: number,
): GPUTexture {
  requireSameShape(images);
  const [{ name, image: first }] = images;
  const size = Math.max(first.width, first.height);
  const skipped = Math.min(first.levels.length - 1, Math.max(0, Math.ceil(Math.log2(size / maxSize))));
  const texture = device.createTexture({
    label: name,
    size: [first.width >> skipped, first.height >> skipped, first.layers * images.length],
    format: first.format,
    mipLevelCount: first.levels.length - skipped,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  images.forEach(({ image }, i) => {
    image.levels.slice(skipped).forEach((data, mipLevel) => {
      const columns = blocksAcross(texture.width, mipLevel);
      const rows = blocksAcross(texture.height, mipLevel);
      device.queue.writeTexture(
        { texture, mipLevel, origin: [0, 0, i * first.layers] },
        data,
        { bytesPerRow: columns * BLOCK_BYTES, rowsPerImage: rows },
        [columns * 4, rows * 4, first.layers],
      );
    });
  });
  return texture;
}

/** 小于 4 像素的 mip 也占整块。 */
function blocksAcross(length: number, mip: number): number {
  return Math.ceil(Math.max(1, length >> mip) / 4);
}

function requireSameShape(images: readonly NamedImage[]): void {
  const shapeOf = ({ image }: NamedImage): string =>
    `${image.format} ${image.width}×${image.height}×${image.layers}，${image.levels.length} 级`;
  const [first] = images;
  const odd = images.find((image) => shapeOf(image) !== shapeOf(first));
  if (odd) throw new Error(`${odd.name} 是 ${shapeOf(odd)}，和 ${first.name} 的 ${shapeOf(first)} 不一样`);
}
