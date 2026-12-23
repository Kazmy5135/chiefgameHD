import sharp from 'sharp';

const ROW_ALIGNMENT = 256;

/** 把贴图的一级读回内存，去掉行尾的对齐填充。 */
export async function readTexture(
  device: GPUDevice,
  texture: GPUTexture,
  bytesPerTexel: number,
): Promise<Buffer> {
  const { width, height } = texture;
  const rowBytes = width * bytesPerTexel;
  const bytesPerRow = Math.ceil(rowBytes / ROW_ALIGNMENT) * ROW_ALIGNMENT;
  const staging = device.createBuffer({
    size: bytesPerRow * height,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  const encoder = device.createCommandEncoder();
  encoder.copyTextureToBuffer({ texture }, { buffer: staging, bytesPerRow }, [width, height]);
  device.queue.submit([encoder.finish()]);
  await staging.mapAsync(GPUMapMode.READ);
  const padded = Buffer.from(staging.getMappedRange());
  const packed = Buffer.alloc(rowBytes * height);
  for (let y = 0; y < height; y++)
    padded.copy(packed, y * rowBytes, y * bytesPerRow, y * bytesPerRow + rowBytes);
  staging.destroy();
  return packed;
}

/** rgba8 贴图转成 PNG。 */
export async function encodePng(device: GPUDevice, texture: GPUTexture): Promise<Buffer> {
  const { width, height } = texture;
  const pixels = await readTexture(device, texture, 4);
  return sharp(pixels, { raw: { width, height, channels: 4 } })
    .removeAlpha()
    .png()
    .toBuffer();
}
