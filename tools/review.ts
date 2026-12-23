/**
 * 五个机位一次截完、和效果图比完，出一张总表。每次合并都跑，看是变好还是变坏：
 *   pnpm review                        和上次记录比，排队时在别的截图前面
 *   pnpm review --record "换上正式穹顶"   比完把分数记进 docs/progress/，随提交进仓库
 *   pnpm review --models _sculta        换上另一套模型来比（不能记录），图在 output/review/_sculta/
 *   pnpm review --shot 01_dry,02_rain  只看几个机位（不能记录）
 * 效果图目录用 --concept-dir 或环境变量 CHIEFGAME_CONCEPT_DIR。
 * 图在 output/review/：<场景>_overview.jpg 是总表，*_vs_*.png 是每个机位的四格对照。
 */
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { compareImages } from './compare/compareImages.ts';
import { captureScene } from './lib/captureScene.ts';
import { conceptShots } from './lib/conceptShots.ts';
import { ROOT } from './lib/paths.ts';
import { appendHistory, readHistory, toScore, type Score } from './review/history.ts';
import { writeOverview, type OverviewRow } from './review/overview.ts';
import { judge, type MetricRow } from './review/verdict.ts';

const SEED = 1;
const TREND_MARKS = { better: '↑好', worse: '↓坏', same: '' } as const;

const { values } = parseArgs({
  options: {
    scene: { type: 'string', default: 'scald_eaves' },
    shot: { type: 'string' },
    quality: { type: 'string', default: 'high' },
    size: { type: 'string', default: '1920x1080' },
    models: { type: 'string' },
    record: { type: 'string' },
    'concept-dir': { type: 'string' },
  },
});
const { scene, quality, size, models, record } = values;
if (record !== undefined && values.shot !== undefined) throw new Error('只截几个机位时不能记录，去掉 --shot');
if (record !== undefined && models !== undefined)
  throw new Error('记录的是仓库里正在用的那套模型，去掉 --models');

const out = path.join(ROOT, 'output/review', models ?? '');
const wanted = conceptShots(scene, values.shot);
const files = await captureScene({
  scene,
  quality,
  seed: SEED,
  models,
  shots: wanted.map(({ name }) => name),
  size,
  out,
  job: values.shot === undefined && models === undefined ? 'review' : 'shot',
});

const previous = (await readHistory(scene)).findLast((entry) => entry.quality === quality);
const scores: Record<string, Score> = {};
const rows: OverviewRow[] = [];
for (const [i, { name, conceptFile, samples }] of wanted.entries()) {
  const comparison = await compareImages(files[i], conceptFile, samples);
  scores[name] = toScore(comparison);
  const metrics = judge(scores[name], previous?.shots[name]);
  const { shot, concept, heat } = comparison;
  rows.push({ name, metrics, images: [shot, concept, heat] });
  console.log(`${name.padEnd(10)} ${metrics.map(formatMetric).join('   ')}`);
}

const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
const against = previous ? `对比 ${previous.commit}「${previous.note}」` : '还没有记录可比';
const overview = path.join(out, `${scene}_overview.jpg`);
await writeOverview(
  overview,
  `${scene} · ${models ?? '默认模型'} · ${quality} · ${commit}  ${against}  （实机 / 效果图 / 色差）`,
  rows,
);
console.log(`${against}\n${overview}`);

if (record !== undefined) {
  const date = new Date().toISOString().slice(0, 10);
  await appendHistory(scene, { date, commit, note: record, quality, shots: scores });
}

function formatMetric({ label, value, change, trend }: MetricRow): string {
  return `${label} ${value}${change && ` (${change}${TREND_MARKS[trend]})`}`;
}
