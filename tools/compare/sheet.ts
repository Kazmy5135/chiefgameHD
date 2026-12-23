import sharp from 'sharp';
import type { RgbImage } from './metrics.ts';

/** 色差到这个值就画成最亮。 */
const MAX_DIFFERENCE = 40;

/** 四格图：左上实机，右上效果图，左下轮廓叠加，右下色差热图。 */
export async function writeSheet(
  file: string,
  images: { shot: RgbImage; concept: RgbImage; outline: RgbImage; heat: RgbImage },
): Promise<void> {
  const { width, height } = images.shot;
  const tiles = [images.shot, images.concept, images.outline, images.heat];
  await sharp({ create: { width: width * 2, height: height * 2, channels: 3, background: '#000' } })
    .composite(
      tiles.map(({ data }, i) => ({
        input: Buffer.from(data),
        raw: { width, height, channels: 3 },
        left: (i % 2) * width,
        top: (i >> 1) * height,
      })),
    )
    .png()
    .toFile(file);
}

/** 两张图各半透明叠在一起，再描轮廓：红是实机，青是效果图，重合处发白。 */
export function drawOutline(
  shot: RgbImage,
  concept: RgbImage,
  shotEdges: Uint8Array,
  conceptEdges: Uint8Array,
): RgbImage {
  const data = shot.data.map((value, i) => {
    const edge = i % 3 === 0 ? shotEdges : conceptEdges;
    return edge[Math.floor(i / 3)] ? 255 : (value + concept.data[i]) / 4;
  });
  return { ...shot, data };
}

/** 色差越大越亮：黑 → 红 → 黄 → 白。 */
export function drawHeat(difference: Float32Array, width: number, height: number): RgbImage {
  const data = new Uint8Array(difference.length * 3);
  difference.forEach((value, i) => {
    const heat = Math.min(value / MAX_DIFFERENCE, 1) * 3;
    for (let channel = 0; channel < 3; channel++)
      data[i * 3 + channel] = Math.min(Math.max(heat - channel, 0), 1) * 255;
  });
  return { data, width, height };
}
