/**
 * 截图。例：
 *   pnpm shot --scene test_bench --shot hero --weather 60 --quality capture
 *   pnpm shot --scene test_bench --shot hero --software
 *   pnpm shot --scene test_bench --shot hero --software --texture ambientOcclusion --scale 1
 * 省略 --shot 截全部机位；省略 --weather 用机位自己的时刻。输出到 output/。
 * --software 在处理器上渲染一张小图，不占显卡、不用排队，十几秒一张；正式对图仍用真显卡。
 * --texture 改看渲染图里的一张中间贴图，--scale 是亮度倍数。
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import type { QualityTier } from '../src/engine/index.ts';
import { captureShot, requireHardwareAdapter, requireNoErrors, withScenePage } from './lib/page.ts';
import { ROOT } from './lib/paths.ts';
import { createSoftwareEngine } from './software/engine.ts';

const { values } = parseArgs({
  options: {
    scene: { type: 'string', default: 'test_bench' },
    shot: { type: 'string' },
    weather: { type: 'string' },
    quality: { type: 'string' },
    seed: { type: 'string', default: '1' },
    size: { type: 'string' },
    software: { type: 'boolean', default: false },
    texture: { type: 'string' },
    scale: { type: 'string', default: '1' },
    out: { type: 'string', default: path.join(ROOT, 'output') },
  },
});

const { scene, out, software } = values;
const quality = values.quality ?? (software ? 'low' : 'capture');
const size = values.size ?? (software ? '640x360' : '1920x1080');
const [width, height] = size.split('x').map(Number);
const seed = Number(values.seed);
const weatherTime = values.weather === undefined ? undefined : Number(values.weather);

if (values.texture && !software) throw new Error('--texture 要和 --software 一起用');
await mkdir(out, { recursive: true });
await (software ? shootInNode() : shootInBrowser());

async function shootInBrowser(): Promise<void> {
  await withScenePage({ scene, quality, seed }, async (page) => {
    console.log(`显卡：${await requireHardwareAdapter(page)}`);
    for (const shot of selectShots(await page.evaluate(() => window.automation!.shots)))
      await save(shot, quality, await captureShot(page, { shot, weatherTime, width, height }));
    await requireNoErrors(page);
  });
}

async function shootInNode(): Promise<void> {
  const { engine, readImage } = await createSoftwareEngine({
    tier: quality as QualityTier,
    seed,
    width,
    height,
  });
  const { texture, scale } = values;
  if (texture) engine.renderer.debugView = { texture, scale: Number(scale), layer: 0, mip: 0 };
  const scenePath = `scenes/${scene}`;
  await engine.loadScene(scenePath);
  for (const shot of selectShots(Object.keys(engine.shots))) {
    await engine.stage(scenePath, shot, weatherTime);
    await save(shot, texture ?? 'software', await readImage());
  }
  const errors = [...engine.gpu.errors, ...(await engine.shaders.collectErrors())];
  // 软件设备不会自己退出
  process.exit(errors.length > 0 ? 1 : 0);
}

function selectShots(all: readonly string[]): readonly string[] {
  return values.shot ? [values.shot] : all;
}

async function save(shot: string, kind: string, image: Buffer): Promise<void> {
  const moment = weatherTime === undefined ? '' : `_t${weatherTime}`;
  const file = path.join(out, `${scene}_${shot}${moment}_${kind}.png`);
  await writeFile(file, image);
  console.log(file);
}
