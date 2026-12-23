import type { PluginContext } from '#engine';
import { flipbookImagePath, type Flipbook, type FlipbookImage } from './flipbook.ts';

export interface FlipbookTextures {
  readonly light: GPUTexture;
  readonly motion: GPUTexture;
}

/** 把所有序列图装进两个贴图数组，这样各种汽可以在一次绘制里混着排序。 */
export async function loadFlipbookTextures(
  textures: PluginContext['textures'],
  books: readonly Flipbook[],
): Promise<FlipbookTextures> {
  const load = (image: FlipbookImage): Promise<GPUTexture> =>
    textures.loadArray(books.map(({ path }) => flipbookImagePath(path, image)));
  const [light, motion] = await Promise.all([load('light'), load('motion')]);
  return { light, motion };
}
