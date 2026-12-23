/**
 * 在处理器上画展台上的怪，一个动作一张连环图，用正式模型和材质。不占显卡、不用排队，调动作时用它；定了再 record。例：
 *   node tools/creatures/strip.ts --creature roof_lamp --show 倒油,甩链 --models _small --seconds 4
 * 动作写清单里的中文名、动作名、状态名都行；省略 --show 就把清单画一遍。输出到 output/strips/。
 * --from 从第几秒开始画；--cells 画几格。
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { ContentLibrary, FIXED_STEP } from '../../src/engine/index.ts';
import { listExhibits, showExhibit, viewExhibit } from '../../src/plugins/creatures/index.ts';
import { readContentFiles } from '../lib/content.ts';
import { ROOT } from '../lib/paths.ts';
import { createSoftwareEngine } from '../software/engine.ts';

const COLUMNS = 4;
const ENTER_STEPS = 6;
const DRAWN_STEPS = 3;

const { values } = parseArgs({
  options: {
    creature: { type: 'string', default: 'kettle_crab' },
    show: { type: 'string' },
    models: { type: 'string' },
    seconds: { type: 'string', default: '4' },
    from: { type: 'string', default: '0' },
    cells: { type: 'string', default: '12' },
    size: { type: 'string', default: '480x270' },
    yaw: { type: 'string', default: '35' },
    pitch: { type: 'string', default: '10' },
    zoom: { type: 'string', default: '1' },
    out: { type: 'string', default: path.join(ROOT, 'output/strips') },
  },
});
const { creature, models, out } = values;
const [width, height] = values.size.split('x').map(Number);
const cells = Number(values.cells);
const angles = { yaw: Number(values.yaw), pitch: Number(values.pitch) };

const found = listExhibits(new ContentLibrary(readContentFiles())).find(({ id }) => id === creature);
if (!found) throw new Error(`没有怪物 ${creature} 的展示清单`);
const { items, view, scene } = found;
const near = { ...found, view: { ...view, distance: view.distance / Number(values.zoom) } };
const shows = values.show?.split(',') ?? items.map(({ label }) => label);

const { engine, readImage } = await createSoftwareEngine({ tier: 'low', seed: 1, models, width, height });
const draw = engine.renderer.render.bind(engine.renderer);
const skip = (): void => {};
await engine.loadScene(`scenes/${scene}`);
await mkdir(out, { recursive: true });
stage(shows[0]);
// 天气跳到位，展台、灯光、材质都载完；第二遍展台上的模型才在
await engine.settleAt(engine.shots[engine.defaultShot].weatherTime);
await engine.settleAt(engine.shots[engine.defaultShot].weatherTime);
for (const show of shows) {
  // 重新放一只，从头演起；模型载过了，几帧就进场
  stage(show);
  await play(ENTER_STEPS * FIXED_STEP);
  await play(Number(values.from));
  const frames: Buffer[] = [];
  for (let i = 0; i < cells; i++) {
    frames.push(await readImage());
    await play(Number(values.seconds) / cells);
  }
  const file = path.join(out, `${creature}-${show}.png`);
  await writeStrip(file, frames);
  console.log(file);
}
const errors = [...engine.gpu.errors, ...(await engine.shaders.collectErrors())];
if (errors.length > 0) console.error(errors.slice(0, 10).join('\n'));
// 软件设备不会自己退出
process.exit(errors.length > 0 ? 1 : 0);

function stage(show: string): void {
  const listed = items.find((item) => item.label === show || item.exhibit.show === show);
  showExhibit(engine.world, listed?.exhibit ?? { ...items[0].exhibit, then: [], show });
}

/** 往下演这么久。处理器上渲染慢，只画取图前的几帧，够时域效果收敛。 */
async function play(seconds: number): Promise<void> {
  const steps = Math.round(seconds / FIXED_STEP);
  for (let left = steps; left > 0; left--) {
    engine.camera = { ...engine.camera, ...viewExhibit(engine.world, near, angles) };
    engine.renderer.render = left > DRAWN_STEPS ? skip : draw;
    engine.frame(FIXED_STEP);
    // 新放上去的模型在两步之间载入
    await engine.gpu.device.queue.onSubmittedWorkDone();
  }
}

async function writeStrip(file: string, frames: readonly Buffer[]): Promise<void> {
  const rows = Math.ceil(frames.length / COLUMNS);
  const canvas = { width: width * COLUMNS, height: height * rows, channels: 3, background: '#000' } as const;
  const placed = frames.map((input, i) => ({
    input,
    left: (i % COLUMNS) * width,
    top: Math.floor(i / COLUMNS) * height,
  }));
  await sharp({ create: canvas }).composite(placed).png().toFile(file);
}
