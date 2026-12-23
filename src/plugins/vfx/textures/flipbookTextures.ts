import { flipbookImagePath, type Flipbook, type FlipbookImage } from './flipbook.ts';
import { parseKtx2, type Bc7Image } from './ktx2.ts';

const BLOCK_BYTES = 16;

export interface FlipbookTextures {
  readonly light: GPUTexture;
  readonly motion: GPUTexture;
}

/** 把所有序列图装进两个贴图数组，这样各种汽可以在一次绘制里混着排序。 */
export async function loadFlipbookTextures(
  device: GPUDevice,
  books: readonly Flipbook[],
): Promise<FlipbookTextures> {
  const load = async (image: FlipbookImage): Promise<GPUTexture> => {
    const paths = books.map(({ path }) => flipbookImagePath(path, image));
    return createArray(device, `vfx.flipbook.${image}`, paths, await Promise.all(paths.map(fetchImage)));
  };
  const [light, motion] = await Promise.all([load('light'), load('motion')]);
  return { light, motion };
}

/** 各文件的层首尾相接，拼成一个数组。 */
function createArray(
  device: GPUDevice,
  label: string,
  paths: readonly string[],
  images: readonly Bc7Image[],
): GPUTexture {
  const shapeOf = ({ width, height, layers, levels }: Bc7Image): string =>
    `${width}×${height}×${layers}，${levels.length} 级`;
  const [first] = images;
  const odd = images.findIndex((image) => shapeOf(image) !== shapeOf(first));
  if (odd >= 0) {
    throw new Error(`${paths[odd]} 是 ${shapeOf(images[odd])}，和 ${paths[0]} 的 ${shapeOf(first)} 不一样`);
  }
  const { width, height, layers, levels } = first;
  const texture = device.createTexture({
    label,
    size: [width, height, layers * images.length],
    format: 'bc7-rgba-unorm',
    mipLevelCount: levels.length,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  images.forEach((image, i) => {
    image.levels.forEach((data, mipLevel) => {
      const [w, h] = [width >> mipLevel, height >> mipLevel];
      const layout = { bytesPerRow: (w / 4) * BLOCK_BYTES, rowsPerImage: h / 4 };
      device.queue.writeTexture({ texture, mipLevel, origin: [0, 0, i * layers] }, data, layout, [
        w,
        h,
        layers,
      ]);
    });
  });
  return texture;
}

async function fetchImage(path: string): Promise<Bc7Image> {
  const response = await fetch(path);
  if (!response.ok)
    throw new Error(`读不到 ${path}（${response.status}），先跑 node tools/vfx/bakeFlipbook.ts`);
  return parseKtx2(await response.arrayBuffer(), path);
}
