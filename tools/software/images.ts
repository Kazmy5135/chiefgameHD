import sharp from 'sharp';

/** 顶替浏览器的 ImageBitmap：解好的 RGBA 像素。 */
interface DecodedImage {
  readonly pixels: Uint8Array<ArrayBuffer>;
  readonly width: number;
  readonly height: number;
  close(): void;
}

/** Node 没有图片解码，用 sharp 补上引擎用到的两个接口。 */
export function installImageDecoding(device: GPUDevice): void {
  Object.assign(globalThis, { createImageBitmap: decode });
  Object.defineProperty(device.queue, 'copyExternalImageToTexture', {
    value: ({ source }: { source: DecodedImage }, target: GPUTexelCopyTextureInfo, size: GPUExtent3D) =>
      device.queue.writeTexture(target, source.pixels, { bytesPerRow: source.width * 4 }, size),
  });
}

async function decode(
  blob: Blob,
  { resizeWidth, resizeHeight }: ImageBitmapOptions = {},
): Promise<DecodedImage> {
  const image = sharp(Buffer.from(await blob.arrayBuffer()));
  if (resizeWidth && resizeHeight) image.resize(resizeWidth, resizeHeight, { fit: 'fill' });
  const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { pixels: new Uint8Array(data), width: info.width, height: info.height, close: () => undefined };
}
