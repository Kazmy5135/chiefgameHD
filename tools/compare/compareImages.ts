import path from 'node:path';
import sharp from 'sharp';
import type { CameraShot } from '../../src/engine/scene/sceneConfig.ts';
import {
  averageLab,
  blockAverages,
  colorDifference,
  findEdges,
  linearToLab,
  sampleLab,
  structuralSimilarity,
  toLab,
  type Lab,
  type RgbImage,
} from './metrics.ts';
import { drawHeat, drawOutline, writeSheet } from './sheet.ts';

/** 统一缩到这个宽度再比，效果图的细小笔触不算差异。 */
const WIDTH = 1280;
const EDGE_THRESHOLD = 12;
/** 大块色差的格子，像素。这么大一格里纹理细节都平均掉了，只剩光和颜色。 */
const BLOCK_SIZE = 40;

export interface SampleResult {
  readonly label: string;
  readonly actual: Lab;
  readonly target: Lab;
  readonly difference: number;
}

export interface Comparison {
  readonly shot: RgbImage;
  readonly concept: RgbImage;
  readonly heat: RgbImage;
  /** 逐像素色差的平均，越小越像。 */
  readonly colorDifference: number;
  /** 大块色差的平均：只看光和颜色，不受纹理细节影响。 */
  readonly blockDifference: number;
  /** 结构相似，1 完全一样。 */
  readonly similarity: number;
  readonly average: { readonly shot: Lab; readonly concept: Lab };
  readonly samples: readonly SampleResult[];
  /** 四格对照图的路径。 */
  readonly sheet: string;
}

/** 比较一张实机截图和一张效果图，并在截图旁边写出四格对照图。 */
export async function compareImages(
  shotFile: string,
  conceptFile: string,
  samples: CameraShot['samples'],
): Promise<Comparison> {
  const { width, height: fullHeight } = await sharp(shotFile).metadata();
  const height = Math.round((WIDTH * fullHeight) / width);
  const [shot, concept] = await Promise.all([shotFile, conceptFile].map((file) => read(file, height)));
  const [shotLab, conceptLab] = [toLab(shot), toLab(concept)];
  const difference = colorDifference(shotLab, conceptLab);
  const heat = drawHeat(difference, WIDTH, height);

  const [name, conceptName] = [shotFile, conceptFile].map((file) => path.parse(file).name);
  const sheet = path.join(path.dirname(shotFile), `${name}_vs_${conceptName}.png`);
  const [shotEdges, conceptEdges] = [shotLab, conceptLab].map((lab) => findEdges(lab, WIDTH, EDGE_THRESHOLD));
  const outline = drawOutline(shot, concept, shotEdges, conceptEdges);
  await writeSheet(sheet, { shot, concept, outline, heat });

  const [shotBlocks, conceptBlocks] = [shotLab, conceptLab].map((lab) =>
    blockAverages(lab, WIDTH, BLOCK_SIZE),
  );
  return {
    shot,
    concept,
    heat,
    colorDifference: mean(difference),
    blockDifference: mean(colorDifference(shotBlocks, conceptBlocks)),
    similarity: structuralSimilarity(shotLab, conceptLab, WIDTH),
    average: { shot: averageLab(shotLab), concept: averageLab(conceptLab) },
    samples: samples.map(({ label, uv, color }) => {
      const [actual, target] = [sampleLab(shotLab, WIDTH, uv), linearToLab(...color)];
      const delta = Math.hypot(...actual.map((value, i) => value - target[i]));
      return { label, actual, target, difference: delta };
    }),
    sheet,
  };
}

/** 读成同样大小；画幅不同时居中裁切。 */
async function read(file: string, height: number): Promise<RgbImage> {
  const data = await sharp(file)
    .resize(WIDTH, height, { fit: 'cover' })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer();
  return { data, width: WIDTH, height };
}

function mean(values: Float32Array): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}
