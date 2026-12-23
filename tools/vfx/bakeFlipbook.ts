/**
 * 模拟并渲染一套烟的序列图：
 *   node tools/vfx/bakeFlipbook.ts steam_puff [--draft] [--out 目录]
 * --draft 用一半的贴图和更粗的网格，十来秒出结果，调形状时用。
 * 读 content/effects/flipbooks/<名字>.json，写 public/assets/vfx/ 下的两个 KTX2（BC7）。结果只取决于配置。
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import {
  FLIPBOOK_DIRECTORY,
  flipbookImagePath,
  flipbookMips,
  flipbookSchema,
  MOTION_SHRINK,
  type Flipbook,
  type FlipbookImage,
} from '../../src/plugins/vfx/textures/flipbook.ts';
import { BlockAtlas } from './atlas.ts';
import { WorkerPool } from '../lib/workerPool.ts';
import { writeKtx2 } from '../textures/ktx2Writer.ts';
import type { RenderJob, RenderResult, RenderSettings } from './renderWorker.ts';
import { SmokeSimulation, visibleRadius, type SmokeFrame } from './smokeSimulation.ts';

const ROOT = path.resolve(import.meta.dirname, '../..');
const SUBSTEPS = 2;
/** 第一帧之前先翻卷一会儿，占总时长的比例；一上来就是一堆圆球太假。 */
const LEAD_IN = 0.12;
/** 机器上还有别的活在跑，少占几个核。 */
const WORKERS = 4;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    draft: { type: 'boolean', default: false },
    out: { type: 'string', default: path.join(ROOT, 'public/assets') },
  },
});
const [name] = positionals;
if (!name) throw new Error('用法：node tools/vfx/bakeFlipbook.ts <序列图名字>');
const book = await readBook(name);
await bake(values.draft ? draftOf(book) : book, values.out);

async function readBook(bookName: string): Promise<Flipbook> {
  const contentPath = `effects/flipbooks/${bookName}`;
  const text = await readFile(path.join(ROOT, 'content', `${contentPath}.json`), 'utf8');
  return { path: contentPath, ...flipbookSchema.parse(JSON.parse(text)) };
}

function draftOf(full: Flipbook): Flipbook {
  const resolution = Math.round(full.simulation.resolution * 0.7);
  return { ...full, cellSize: full.cellSize / 2, simulation: { ...full.simulation, resolution } };
}

async function bake(book: Flipbook, output: string): Promise<void> {
  const { columns, rows, cellSize, motionScale, simulation } = book;
  const count = columns * rows;
  const frameDuration = simulation.duration / count;
  const motionCell = cellSize / MOTION_SHRINK;
  const fluid = new SmokeSimulation(simulation);
  for (let i = 0; i < count * SUBSTEPS * LEAD_IN; i++) fluid.step(frameDuration / SUBSTEPS);
  const first = fluid.snapshot();
  const densityScale = simulation.opticalDepth / thickestColumn(first);
  const mips = flipbookMips(cellSize);
  const settings: RenderSettings = { book, densityScale, frameDuration, motionCell, mips };
  const script = new URL('./renderWorker.ts', import.meta.url);
  const pool = new WorkerPool<RenderJob, RenderResult>(script, WORKERS, settings);

  const light = new BlockAtlas(columns, rows, cellSize, 2, mips);
  const motion = new BlockAtlas(columns, rows, motionCell, 1, 1);
  let fastest = 0;
  const place = (result: RenderResult): void => {
    light.place(result.index, 0, result.positive);
    light.place(result.index, 1, result.negative);
    motion.place(result.index, 0, [result.motion]);
    fastest = Math.max(fastest, result.fastest);
  };
  let frame = first;
  let extent = framingOf(first, 0);
  for (let index = 0; index < count; index++) {
    for (let i = 0; i < SUBSTEPS; i++) fluid.step(frameDuration / SUBSTEPS);
    const next = fluid.snapshot();
    const nextExtent = framingOf(next, extent);
    await pool.submit({ index, frame, framing: { extent, nextExtent } }, place);
    [frame, extent] = [next, nextExtent];
  }
  await pool.close();
  if (fastest > motionScale)
    console.warn(`运动矢量超出范围：最大 ${fastest.toFixed(3)}，motionScale 是 ${motionScale}`);

  await mkdir(path.join(output, FLIPBOOK_DIRECTORY), { recursive: true });
  const save = (atlas: BlockAtlas, image: FlipbookImage): Promise<void> =>
    writeFile(path.join(output, flipbookImagePath(book.path, image)), writeKtx2(atlas.toImage()));
  await Promise.all([save(light, 'light'), save(motion, 'motion')]);
  console.log(`${book.path}：${count} 帧，最大帧间位移 ${fastest.toFixed(3)} 格`);
}

/** 取景框的边长：四周留一点空，只放大不缩小。 */
function framingOf(frame: SmokeFrame, previous: number): number {
  return Math.min(Math.max(previous, visibleRadius(frame) * 2.3), 1);
}

/** 沿视线最厚的一列有多厚（以格宽为单位）。 */
function thickestColumn({ density, size }: SmokeFrame): number {
  let thickest = 0;
  for (let column = 0; column < size * size; column++) {
    let sum = 0;
    for (let z = 0; z < size; z++) sum += density[column + z * size * size];
    thickest = Math.max(thickest, sum / size);
  }
  return thickest;
}
