/**
 * 在处理器上把一段特效拍成一张连续小图，不占显卡、不用排队；定稿前都用它。例：
 *   node tools/vfx/strip.ts --scene test_bench --shot hero --weather 60 --seconds 2
 *   node tools/vfx/strip.ts --creature eaves_sovereign --show king_ink --skip 1.8 --seconds 3
 * 输出 output/<场景>_<机位或动作>_strip.png，从左到右、从上到下。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { ContentLibrary } from '../../src/engine/index.ts';
import { listExhibits, showExhibit, viewExhibit } from '../../src/plugins/creatures/index.ts';
import { readContentFiles } from '../lib/content.ts';
import { ROOT } from '../lib/paths.ts';
import { createSoftwareEngine } from '../software/engine.ts';

const FRAMES_PER_SECOND = 30;
/** 跳过的那段不拍，走得粗一点。 */
const SKIPPED_PER_SECOND = 15;

const { values } = parseArgs({
  options: {
    scene: { type: 'string', default: 'test_bench' },
    shot: { type: 'string', default: 'hero' },
    weather: { type: 'string', default: '20' },
    seconds: { type: 'string', default: '2' },
    /** 拍几张。 */
    cells: { type: 'string', default: '9' },
    columns: { type: 'string', default: '3' },
    size: { type: 'string', default: '480x270' },
    models: { type: 'string' },
    /** 看哪只怪，演哪个动作（清单里的中文名或动作名）；场景和机位按它的清单。 */
    creature: { type: 'string' },
    show: { type: 'string', default: '' },
    /** 从动作的第几秒拍起。 */
    skip: { type: 'string', default: '0' },
    yaw: { type: 'string', default: '35' },
    pitch: { type: 'string', default: '10' },
    zoom: { type: 'string', default: '1' },
    /** 机位往上挪几米。 */
    lift: { type: 'string', default: '0' },
    quality: { type: 'string', default: 'low' },
    out: { type: 'string', default: path.join(ROOT, 'output') },
  },
});
const [width, height] = values.size.split('x').map(Number);
const [cells, columns] = [Number(values.cells), Number(values.columns)];
const total = Math.max(cells, Math.round(Number(values.seconds) * FRAMES_PER_SECOND));

const { engine, readImage } = await createSoftwareEngine({
  tier: values.quality as 'low' | 'high',
  seed: 1,
  models: values.models,
  width,
  height,
});
const { name, follow } = values.creature ? await stageCreature(values.creature) : await stageShot();
for (let i = 0; i < Number(values.skip) * SKIPPED_PER_SECOND; i++) step(SKIPPED_PER_SECOND);
const images: Buffer[] = [];
for (let i = 0; i < total; i++) {
  step(FRAMES_PER_SECOND);
  if (images.length < cells && i >= Math.floor((images.length * total) / cells))
    images.push(await readImage());
}

await mkdir(values.out, { recursive: true });
const file = path.join(values.out, `${name}_strip.png`);
const sheet = { width: width * columns, height: height * Math.ceil(cells / columns), channels: 3 as const };
const placed = images.map((input, i) => ({
  input,
  left: (i % columns) * width,
  top: Math.floor(i / columns) * height,
}));
await writeFile(
  file,
  await sharp({ create: { ...sheet, background: '#000' } })
    .composite(placed)
    .png()
    .toBuffer(),
);
console.log(file);
const errors = [...engine.gpu.errors, ...(await engine.shaders.collectErrors())];
for (const error of errors) console.error(error);
// 软件设备不会自己退出
process.exit(errors.length > 0 ? 1 : 0);

function step(perSecond: number): void {
  follow();
  engine.frame(1 / perSecond);
}

async function stageShot(): Promise<{ name: string; follow: () => void }> {
  const { scene, shot, weather } = values;
  await engine.stage(`scenes/${scene}`, shot, Number(weather));
  return { name: `${scene}_${shot}`, follow: () => undefined };
}

/** 让怪上展台演指定的动作，机位跟着它走。 */
async function stageCreature(id: string): Promise<{ name: string; follow: () => void }> {
  const found = listExhibits(new ContentLibrary(readContentFiles())).find((exhibited) => exhibited.id === id);
  if (!found) throw new Error(`没有怪物 ${id} 的展示清单`);
  const listed = found.items.find(({ label, exhibit }) => [label, exhibit.show].includes(values.show));
  await engine.loadScene(`scenes/${found.scene}`);
  showExhibit(engine.world, listed?.exhibit ?? { ...found.items[0].exhibit, show: values.show });
  // 先走一遍让展台放上新的、模型载完，它才会进场
  await engine.settleAt(Number(values.weather));
  await engine.settleAt(Number(values.weather));
  const { height: eye, distance } = found.view;
  const view = { height: eye + Number(values.lift), distance: distance / Number(values.zoom) };
  const angle = { yaw: Number(values.yaw), pitch: Number(values.pitch) };
  return {
    name: `${id}_${listed?.exhibit.show ?? values.show}`,
    follow: () => {
      engine.camera = { ...engine.camera, ...viewExhibit(engine.world, { ...found, view }, angle) };
    },
  };
}
