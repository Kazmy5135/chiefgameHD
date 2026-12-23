import { mkdir, writeFile } from 'node:fs/promises';
import type { QualityTier } from '../../src/engine/index.ts';
import { shotFile, type CaptureOptions } from '../lib/captureScene.ts';
import { createSoftwareEngine } from './engine.ts';

export interface IntermediateView {
  /** 渲染图里的名字。 */
  readonly texture: string;
  /** 亮度倍数。 */
  readonly scale: number;
}

/** 和 captureScene 一样截图，但在处理器上渲染。给了 view 就改画那张中间贴图。截完进程就结束。 */
export async function captureInSoftware(options: CaptureOptions, view?: IntermediateView): Promise<never> {
  const { scene, quality, seed, models, weatherTime, out } = options;
  const [width, height] = options.size.split('x').map(Number);
  const tier = quality as QualityTier;
  const { engine, readImage } = await createSoftwareEngine({ tier, seed, models, width, height });
  if (view) engine.renderer.debugView = { ...view, layer: 0, mip: 0 };
  const path = `scenes/${scene}`;
  await engine.loadScene(path);
  await mkdir(out, { recursive: true });
  for (const shot of options.shots ?? Object.keys(engine.shots)) {
    await engine.stage(path, shot, weatherTime);
    const file = shotFile(out, { scene, shot, quality: view?.texture ?? 'software', weatherTime });
    await writeFile(file, await readImage());
    console.log(file);
  }
  const errors = [...engine.gpu.errors, ...(await engine.shaders.collectErrors())];
  // 软件设备不会自己退出
  process.exit(errors.length > 0 ? 1 : 0);
}
