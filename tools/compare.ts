/**
 * 把实机截图和效果图并排、叠加、算差异。先用 pnpm shot 截好图，然后：
 *   pnpm compare --scene scald_eaves --shot 01_dry --quality capture
 * --shot 可以用逗号隔开写几个，省略就是全部有效果图的机位。也可以直接给两张图：
 *   pnpm compare --image a.png --concept b.png
 * 效果图目录用 --concept-dir 或环境变量 CHIEFGAME_CONCEPT_DIR。
 * 输出 <截图名>_vs_<效果图名>.png：左上实机、右上效果图、左下轮廓（红实机、青效果图）、右下色差热图。
 */
import path from 'node:path';
import { parseArgs } from 'node:util';
import { compareImages, type Comparison } from './compare/compareImages.ts';
import type { Lab } from './compare/metrics.ts';
import { shotFile } from './lib/captureScene.ts';
import { conceptShots } from './lib/conceptShots.ts';
import { ROOT } from './lib/paths.ts';

const { values } = parseArgs({
  options: {
    scene: { type: 'string', default: 'scald_eaves' },
    shot: { type: 'string' },
    quality: { type: 'string', default: 'capture' },
    dir: { type: 'string', default: path.join(ROOT, 'output') },
    image: { type: 'string' },
    concept: { type: 'string' },
    'concept-dir': { type: 'string' },
  },
});
const { scene, quality, dir, image, concept } = values;

if (image && concept) {
  report(image, concept, await compareImages(image, concept, []));
} else {
  for (const { name, conceptFile, samples } of conceptShots(scene, values.shot)) {
    const file = shotFile(dir, { scene, shot: name, quality });
    report(file, conceptFile, await compareImages(file, conceptFile, samples));
  }
}

function report(shot: string, conceptFile: string, result: Comparison): void {
  const { average, samples, sheet } = result;
  console.log(`\n${path.basename(shot)} 对 ${path.basename(conceptFile)}`);
  console.log(`  平均色差 ${result.colorDifference.toFixed(1)}（越小越像，2 以下看不出）`);
  console.log(`  大块色差 ${result.blockDifference.toFixed(1)}（只看光和颜色，不看纹理）`);
  console.log(`  结构相似 ${result.similarity.toFixed(3)}（1 完全一样）`);
  console.log(`  平均 明度/红绿/黄蓝：实机 ${formatLab(average.shot)}，效果图 ${formatLab(average.concept)}`);
  for (const { label, actual, target, difference } of samples)
    console.log(
      `  色差 ${difference.toFixed(0).padStart(3)}  实机 ${formatLab(actual)}  目标 ${formatLab(target)}  ${label}`,
    );
  console.log(`  ${sheet}`);
}

function formatLab(lab: Lab): string {
  return lab.map((value) => value.toFixed(0).padStart(3)).join('/');
}
