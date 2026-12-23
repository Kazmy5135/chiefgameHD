import sharp, { type OverlayOptions } from 'sharp';
import type { RgbImage } from '../compare/metrics.ts';
import type { MetricRow, Trend } from './verdict.ts';

const TILE_WIDTH = 720;
const LABEL_WIDTH = 330;
const GAP = 12;
const HEADER = 64;
const BACKGROUND = '#14110f';
const TREND_COLORS: Readonly<Record<Trend, string>> = {
  better: '#7fc48a',
  worse: '#ff6b4a',
  same: '#8d857a',
};

export interface OverviewRow {
  readonly name: string;
  readonly metrics: readonly MetricRow[];
  /** 从左到右：实机、效果图、色差热图。 */
  readonly images: readonly RgbImage[];
}

/** 总表：一行一个机位，左边是分数，右边是实机、效果图、色差热图。 */
export async function writeOverview(
  file: string,
  title: string,
  rows: readonly OverviewRow[],
): Promise<void> {
  const { width: sourceWidth, height: sourceHeight } = rows[0].images[0];
  const tileHeight = Math.round((TILE_WIDTH * sourceHeight) / sourceWidth);
  const columns = rows[0].images.length;
  const width = LABEL_WIDTH + columns * (TILE_WIDTH + GAP);
  const height = HEADER + rows.length * (tileHeight + GAP);
  const top = (index: number): number => HEADER + index * (tileHeight + GAP);

  const tiles = rows.flatMap(({ images }, row) =>
    images.map(async (image, column): Promise<OverlayOptions> => ({
      input: await shrink(image, tileHeight),
      left: LABEL_WIDTH + column * (TILE_WIDTH + GAP),
      top: top(row),
    })),
  );
  const labels = rows.map(({ name, metrics }, row) => labelSvg(name, metrics, top(row)));
  const heading = text(24, 42, 26, '#e8dccb', title);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${heading}${labels.join('')}</svg>`;
  await sharp({ create: { width, height, channels: 3, background: BACKGROUND } })
    .composite([...(await Promise.all(tiles)), { input: Buffer.from(svg), left: 0, top: 0 }])
    .jpeg({ quality: 90 })
    .toFile(file);
}

function shrink({ data, width, height }: RgbImage, tileHeight: number): Promise<Buffer> {
  return sharp(Buffer.from(data), { raw: { width, height, channels: 3 } })
    .resize(TILE_WIDTH, tileHeight)
    .png()
    .toBuffer();
}

function labelSvg(name: string, metrics: readonly MetricRow[], top: number): string {
  const lines = metrics.map(({ label, value, change, trend }, i) => {
    const y = top + 92 + i * 42;
    return [
      text(24, y, 20, '#b3a897', label),
      text(136, y, 24, '#e8dccb', value),
      text(222, y, 20, TREND_COLORS[trend], change),
    ].join('');
  });
  return text(24, top + 36, 28, '#ffb04a', name) + lines.join('');
}

function text(x: number, y: number, size: number, color: string, content: string): string {
  const escaped = content.replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  return `<text x="${x}" y="${y}" font-family="Microsoft YaHei, sans-serif" font-size="${size}" fill="${color}">${escaped}</text>`;
}
