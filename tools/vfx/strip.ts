/**
 * 在处理器上把一段特效拍成一张连续小图，不占显卡、不用排队；定稿前都用它。例：
 *   node tools/vfx/strip.ts --scene test_bench --shot hero --weather 60 --seconds 2
 *   node tools/vfx/strip.ts --creature eaves_sovereign --show king_ink --skip 1.8 --seconds 3
 *   node tools/vfx/strip.ts --effects hit_iron,hit_horn,hit_flesh --weather 60 --seconds 0.8
 * 输出 output/<场景>_<机位或动作>_strip.png，从左到右、从上到下。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { ContentLibrary, Emitter, Transform, WorldMatrix } from '../../src/engine/index.ts';
import { createWorldMatrix } from '../../src/engine/scene/components.ts';
import {
  CreatureExhibit,
  listExhibits,
  showExhibit,
  viewExhibit,
} from '../../src/plugins/creatures/index.ts';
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
    /** 不要怪，在空地上并排放这几种特效，相隔 spacing 米，喷口离地 lift 米、朝镜头歪 tilt 度，以 drift 米/秒往右拖。 */
    effects: { type: 'string' },
    spacing: { type: 'string', default: '1.6' },
    tilt: { type: 'string', default: '0' },
    drift: { type: 'string', default: '0' },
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
const { name, follow } = await stage();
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

function stage(): Promise<{ name: string; follow: () => void }> {
  if (values.effects) return stageEffects(values.effects.split(','));
  return values.creature ? stageCreature(values.creature) : stageShot();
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

/** 场地是怪物的展台，把怪请下去，特效排成一排。 */
async function stageEffects(names: readonly string[]): Promise<{ name: string; follow: () => void }> {
  const { world } = engine;
  await engine.loadScene('scenes/creature_stage');
  for (const [entity] of [...world.query(CreatureExhibit)]) world.destroy(entity);
  await engine.settleAt(Number(values.weather));
  const [spacing, lift, drift] = [values.spacing, values.lift, values.drift].map(Number);
  const distance = 5 / Number(values.zoom);
  const pitch = (Number(values.pitch) * Math.PI) / 180;
  const target = [0, lift * 0.6 + 0.3, 0] as const;
  engine.camera = {
    ...engine.camera,
    target,
    position: [0, target[1] + Math.sin(pitch) * distance, Math.cos(pitch) * distance],
  };
  const row = names.map((name, i) => {
    const entity = world.create();
    const position = [(i - (names.length - 1) / 2) * spacing, lift, 0];
    world.set(entity, Transform, Transform.schema.parse({ position, rotation: [Number(values.tilt), 0, 0] }));
    world.set(entity, WorldMatrix, createWorldMatrix());
    world.set(entity, Emitter, Emitter.schema.parse({ effect: `effects/${name}` }));
    return entity;
  });
  return {
    name: names.join('+'),
    follow: () => {
      for (const entity of row) world.require(entity, Transform).position[0] += drift / FRAMES_PER_SECOND;
    },
  };
}
