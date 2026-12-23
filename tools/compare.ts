/**
 * 把实机截图和效果图并排、叠加、算差异。先用 pnpm shot 截好图，然后：
 *   pnpm compare --scene scald_blockout --shot 01_dry --quality capture
 * 省略 --shot 比较全部有效果图的机位。也可以直接给两张图：
 *   pnpm compare --image a.png --concept b.png
 * 效果图目录用 --concept-dir 或环境变量 CHIEFGAME_CONCEPT_DIR。
 * 输出 <截图名>_vs_<效果图名>.png：左上实机、右上效果图、左下轮廓（红实机、青效果图）、右下色差热图。
 */
import path from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { camerasConfig, sceneConfig, type CameraShot } from '../src/engine/scene/sceneConfig.ts';
import {
  averageLab,
  colorDifference,
  findEdges,
  linearToLab,
  sampleLab,
  structuralSimilarity,
  toLab,
  type RgbImage,
} from './compare/metrics.ts';
import { drawHeat, drawOutline, writeSheet } from './compare/sheet.ts';
import { conceptDirectory } from './lib/concept.ts';
import { readContent } from './lib/content.ts';
import { ROOT } from './lib/paths.ts';

/** 统一缩到这个宽度再比，效果图的细小笔触不算差异。 */
const WIDTH = 1280;
const EDGE_THRESHOLD = 12;

const { values } = parseArgs({
  options: {
    scene: { type: 'string', default: 'scald_blockout' },
    shot: { type: 'string' },
    quality: { type: 'string', default: 'capture' },
    dir: { type: 'string', default: path.join(ROOT, 'output') },
    image: { type: 'string' },
    concept: { type: 'string' },
    'concept-dir': { type: 'string' },
  },
});

if (values.image && values.concept) await compare(values.image, values.concept, []);
else await compareScene();

async function compareScene(): Promise<void> {
  const content = readContent();
  const { shots } = content.load(content.load(`scenes/${values.scene}`, sceneConfig).cameras, camerasConfig);
  const wanted = Object.entries(shots).filter(
    ([name, shot]) => shot.concept !== undefined && (values.shot === undefined || name === values.shot),
  );
  if (wanted.length === 0) throw new Error(`场景 ${values.scene} 没有带效果图的机位 ${values.shot ?? ''}`);
  for (const [name, shot] of wanted) {
    const image = path.join(values.dir, `${values.scene}_${name}_${values.quality}.png`);
    await compare(image, path.join(conceptDirectory(), shot.concept!), shot.samples);
  }
}

async function compare(shotFile: string, conceptFile: string, samples: CameraShot['samples']): Promise<void> {
  const { width: w, height: h } = await sharp(shotFile).metadata();
  const height = Math.round((WIDTH * h) / w);
  const [shot, concept] = await Promise.all([shotFile, conceptFile].map((file) => read(file, height)));
  const [shotLab, conceptLab] = [toLab(shot), toLab(concept)];
  const difference = colorDifference(shotLab, conceptLab);

  const [name, conceptName] = [shotFile, conceptFile].map((file) => path.parse(file).name);
  const output = path.join(path.dirname(shotFile), `${name}_vs_${conceptName}.png`);
  const [shotEdges, conceptEdges] = [shotLab, conceptLab].map((lab) => findEdges(lab, WIDTH, EDGE_THRESHOLD));
  await writeSheet(output, {
    shot,
    concept,
    outline: drawOutline(shot, concept, shotEdges, conceptEdges),
    heat: drawHeat(difference, WIDTH, height),
  });

  const mean = difference.reduce((sum, value) => sum + value, 0) / difference.length;
  const [ours, theirs] = [averageLab(shotLab), averageLab(conceptLab)].map(formatLab);
  console.log(`\n${path.basename(shotFile)} 对 ${path.basename(conceptFile)}`);
  console.log(`  平均色差 ${mean.toFixed(1)}（越小越像，2 以下看不出）`);
  console.log(`  结构相似 ${structuralSimilarity(shotLab, conceptLab, WIDTH).toFixed(3)}（1 完全一样）`);
  console.log(`  平均 明度/红绿/黄蓝：实机 ${ours}，效果图 ${theirs}`);
  for (const { label, uv, color } of samples) {
    const [actual, target] = [sampleLab(shotLab, WIDTH, uv), linearToLab(...color)];
    const delta = Math.hypot(...actual.map((value, i) => value - target[i]));
    console.log(
      `  色差 ${delta.toFixed(0).padStart(3)}  实机 ${formatLab(actual)}  目标 ${formatLab(target)}  ${label}`,
    );
  }
  console.log(`  ${output}`);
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

function formatLab(lab: readonly number[]): string {
  return lab.map((value) => value.toFixed(0).padStart(3)).join('/');
}
